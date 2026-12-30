package service

import (
	"context"
	"io"
	"math"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// maxCandidatePageSize caps one page of the Candidate's Applications.
const maxCandidatePageSize = 100

// ListMine returns one page of the Candidate's own Applications, filtered and ordered as asked.
// can_start_interview is computed here from the stored status and deadline.
func (s *Service) ListMine(ctx context.Context, candidateID uuid.UUID, role string, filter domain.CandidateListFilter) (domain.CandidatePage, error) {
	if role != candidateRole {
		return domain.CandidatePage{}, apperror.New(apperror.CodeForbidden, "only candidates can list their applications")
	}
	if filter.Page < 1 || filter.PageSize < 1 || filter.PageSize > maxCandidatePageSize {
		return domain.CandidatePage{}, apperror.New(apperror.CodeValidation, "invalid pagination parameters")
	}
	switch filter.Sort {
	case "", domain.CandidateSortRecent, domain.CandidateSortOldest, domain.CandidateSortUpdatedDesc, domain.CandidateSortUpdatedAsc:
	default:
		return domain.CandidatePage{}, apperror.New(apperror.CodeValidation, "invalid sort")
	}
	for _, status := range filter.Statuses {
		switch status {
		case domain.StatusPending, domain.StatusInterviewEligible, domain.StatusInterviewed, domain.StatusApproved, domain.StatusRejected:
		default:
			return domain.CandidatePage{}, apperror.New(apperror.CodeValidation, "invalid status filter")
		}
	}
	offset := int64(filter.Page-1) * int64(filter.PageSize)
	if offset > math.MaxInt32 {
		return domain.CandidatePage{}, apperror.New(apperror.CodeValidation, "invalid pagination parameters")
	}
	repository, ok := s.repository.(CandidateRepository)
	if !ok {
		return domain.CandidatePage{}, apperror.New(apperror.CodeInternal, "candidate applications are not configured")
	}
	items, total, err := repository.ListCandidateApplications(ctx, candidateID, filter, int32(offset))
	if err != nil {
		return domain.CandidatePage{}, err
	}
	if items == nil {
		items = []domain.CandidateApplication{}
	}
	now := time.Now()
	for i := range items {
		candidatePreflight(&items[i], now)
	}
	return domain.CandidatePage{Items: items, Total: total, Page: filter.Page, PageSize: filter.PageSize}, nil
}

// GetMine reads one of the Candidate's own Applications. Another Candidate's Application is not
// found.
func (s *Service) GetMine(ctx context.Context, candidateID uuid.UUID, role string, applicationID uuid.UUID) (domain.CandidateApplication, error) {
	if role != candidateRole {
		return domain.CandidateApplication{}, apperror.New(apperror.CodeForbidden, "only candidates can read their applications")
	}
	repository, ok := s.repository.(CandidateRepository)
	if !ok {
		return domain.CandidateApplication{}, apperror.New(apperror.CodeInternal, "candidate applications are not configured")
	}
	application, err := repository.GetCandidateApplication(ctx, candidateID, applicationID)
	if err != nil {
		return domain.CandidateApplication{}, err
	}
	candidatePreflight(&application, time.Now())
	s.attachPosting(ctx, candidateID, &application)
	s.attachCV(ctx, &application)
	return application, nil
}

// attachCV signs a link to the Candidate's own CV. The Application was read by its owner, and a link that
// cannot be signed leaves the rest of the page readable.
func (s *Service) attachCV(ctx context.Context, a *domain.CandidateApplication) {
	if a.CVPath == nil || *a.CVPath == "" {
		return
	}
	link, err := s.cvLinker.PresignGet(ctx, *a.CVPath, detailLinkTTL)
	if err != nil {
		logger.FromContext(ctx).Warn("application CV link could not be signed",
			logger.Op("application.candidate_cv"), logger.Cause(err))
		return
	}
	a.CV = &domain.DetailCV{URL: link.URL, ExpiresAt: link.ExpiresAt}
}

// maxPostingTextBytes matches the job board's limit for a job description stored as a text object.
const maxPostingTextBytes = 80_000

// candidatePostingRepository and postingTextStore are optional: a service built without them answers
// without the posting content.
type candidatePostingRepository interface {
	CandidatePosting(ctx context.Context, candidateID, applicationID uuid.UUID) (domain.CandidatePosting, error)
}

type postingTextStore interface {
	Download(ctx context.Context, key string) (storage.Object, error)
}

// attachPosting adds what the posting published. It is extra reading material, so a failure is logged and
// leaves the Application (and its Start button) readable.
func (s *Service) attachPosting(ctx context.Context, candidateID uuid.UUID, a *domain.CandidateApplication) {
	repository, ok := s.repository.(candidatePostingRepository)
	if !ok {
		return
	}
	posting, err := repository.CandidatePosting(ctx, candidateID, a.ID)
	if err != nil {
		logger.FromContext(ctx).Warn("application posting content could not be read",
			logger.Op("application.candidate_posting"), logger.Cause(err))
		return
	}
	if store, ok := s.cvLinker.(postingTextStore); ok && posting.ContentPath != "" {
		if posting.RawText, err = readPostingText(ctx, store, posting.ContentPath); err != nil {
			logger.FromContext(ctx).Warn("application posting text could not be read",
				logger.Op("application.candidate_posting"), logger.Cause(err))
		}
	}
	a.Posting = &posting
}

func readPostingText(ctx context.Context, store postingTextStore, key string) (string, error) {
	object, err := store.Download(ctx, key)
	if err != nil {
		return "", err
	}
	defer func() { _ = object.Body.Close() }()
	text, err := io.ReadAll(io.LimitReader(object.Body, maxPostingTextBytes))
	if err != nil {
		return "", err
	}
	return string(text), nil
}

// Read-time expiry is authoritative even between expiry worker passes; reads never mutate capacity. It follows
// the rule of the worker (domain.ExpiredForRejection): an Application whose interview already holds an answer or
// draft is not rejected but closed and evaluated, so it keeps reading interview_eligible, without a start, until
// the interview timeout job moves it to interviewed.
func candidatePreflight(a *domain.CandidateApplication, now time.Time) {
	if !a.ReadAt.IsZero() {
		now = a.ReadAt
	}
	var blocker string
	if domain.ExpiredForRejection(a.Status, a.InterviewDeadline, a.InterviewHasResult, now) {
		a.Status = domain.StatusRejected
		blocker = "deadline_expired"
	} else {
		switch a.Status {
		case domain.StatusPending:
			blocker = "awaiting_cv_review"
			if a.PostingUnavailable {
				blocker = "posting_unavailable"
			}
		case domain.StatusInterviewed:
			blocker = "awaiting_final_decision"
		case domain.StatusApproved, domain.StatusRejected:
			blocker = "application_decided"
		case domain.StatusInterviewEligible:
			if a.PostingUnavailable {
				blocker = "posting_unavailable"
			} else if a.InterviewDeadline == nil {
				blocker = "not_eligible"
			} else if !now.Before(*a.InterviewDeadline) {
				// The window closed, but the interview holds an answer or draft: it is being closed and evaluated.
				blocker = "deadline_expired"
			}
		}
	}
	a.CanStartInterview = blocker == "" && domain.CanStartInterview(a.Status, a.InterviewDeadline, now)
	a.Blocker = nil
	if blocker != "" {
		a.Blocker = &blocker
	}
}
