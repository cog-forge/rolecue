package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const adminRole = "admin"

// Repository is the persistence contract consumed by Job Posting moderation.
type Repository interface {
	List(ctx context.Context, filter domain.ListFilter) ([]domain.PostingSummary, int64, error)
	Get(ctx context.Context, id uuid.UUID) (domain.ReviewPosting, error)
	Decide(ctx context.Context, id uuid.UUID, status domain.PostingStatus, rejectReason *string) error
	SetQuestionComment(ctx context.Context, postingID, questionID uuid.UUID, comment *string) error
}

// TextStore holds the JD that Job Posting creation uploaded; content_path holds its key. It is a
// PDF, or for postings created before PDF upload, a plain-text object.
type TextStore interface {
	Download(ctx context.Context, key string) (storage.Object, error)
	PresignGet(ctx context.Context, key string, ttl time.Duration) (storage.SignedRequest, error)
}

// documentLinkTTL keeps the PDF link valid long enough to read the posting and decide.
const documentLinkTTL = 15 * time.Minute

// maxJDTextBytes matches the Job Posting feature's stored-text cap (4 bytes per rune, 20,000 runes).
const maxJDTextBytes = 4 * 20_000

type EvaluationReader interface {
	ModerationWeights(context.Context, string, uuid.UUID) (evaluationdomain.PostingWeights, error)
}

type AIReviewer interface {
	Review(ctx context.Context, posting domain.ReviewPosting) (domain.AIReviewSummary, error)
}

type Service struct {
	evaluation EvaluationReader
	reviewer   AIReviewer
	repository Repository
	texts      TextStore
	log        *logger.Logger
	notices    *Notices
	cache      cache.Store
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

// New builds the service. Moderation decisions emit structured audit logs via log (they are not currently
// persisted to public.admin_audit_logs).
func New(repository Repository, texts TextStore, log *logger.Logger) (*Service, error) {
	if repository == nil || texts == nil {
		return nil, fmt.Errorf("moderation repository and text store are required")
	}
	if log == nil {
		log = &logger.Logger{Logger: zap.NewNop()}
	}
	return &Service{repository: repository, texts: texts, log: log}, nil
}

// SetEvaluationReader supplies the shared evaluation service without duplicating its defaults.
func (s *Service) SetEvaluationReader(reader EvaluationReader) { s.evaluation = reader }

// SetAIReviewer enables AI-assisted pre-approval summaries for Administrators.
func (s *Service) SetAIReviewer(reviewer AIReviewer) { s.reviewer = reviewer }

func requireAdmin(role string) error {
	if role != adminRole {
		return apperror.New(apperror.CodeForbidden, "only administrators can moderate job postings")
	}
	return nil
}

type listResult struct {
	items []domain.PostingSummary
	total int64
}

func (s *Service) List(ctx context.Context, role string, filter domain.ListFilter) ([]domain.PostingSummary, int64, error) {
	if err := requireAdmin(role); err != nil {
		return nil, 0, err
	}
	if err := validateFilter(filter); err != nil {
		return nil, 0, err
	}
	load := func(loadCtx context.Context) (listResult, error) {
		items, total, err := s.repository.List(loadCtx, filter)
		if err != nil {
			return listResult{}, err
		}
		return listResult{items: items, total: total}, nil
	}
	if s.cache == nil {
		res, err := load(ctx)
		return res.items, res.total, err
	}
	key := fmt.Sprintf("mod:list:e%d:%s", s.cache.Epoch(cache.NSModeration()), cache.HashKey(filter))
	res, err := cache.GetOrLoad(ctx, s.cache, key, 30*time.Second, load)
	if err != nil {
		return nil, 0, err
	}
	if res.items == nil {
		return nil, res.total, nil
	}
	out := make([]domain.PostingSummary, len(res.items))
	copy(out, res.items)
	return out, res.total, nil
}

func (s *Service) Get(ctx context.Context, role string, id uuid.UUID) (domain.ReviewPosting, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ReviewPosting{}, err
	}
	return s.review(ctx, id)
}

func (s *Service) ReviewWithAI(ctx context.Context, role string, id uuid.UUID) (domain.AIReviewSummary, error) {
	if err := requireAdmin(role); err != nil {
		return domain.AIReviewSummary{}, err
	}
	if s.reviewer == nil {
		return domain.AIReviewSummary{}, apperror.New(apperror.CodeInternal, "AI review assistant is currently unavailable.")
	}
	posting, err := s.review(ctx, id)
	if err != nil {
		return domain.AIReviewSummary{}, err
	}
	summary, err := s.reviewer.Review(ctx, posting)
	if err != nil {
		s.log.WithContext(ctx).Warn("admin ai review failed", logger.Op("moderation.ai_review"), logger.String("job_posting_id", id.String()), logger.Cause(err))
		return domain.AIReviewSummary{}, apperror.New(apperror.CodeInternal, "AI review could not be generated right now. Please try again.")
	}
	return summary, nil
}

func (s *Service) CommentQuestion(ctx context.Context, adminID uuid.UUID, role string, postingID, questionID uuid.UUID, rawComment string) (domain.QuestionCommentResult, error) {
	if err := requireAdmin(role); err != nil {
		return domain.QuestionCommentResult{}, err
	}
	trimmed := strings.TrimSpace(rawComment)
	if strings.ContainsRune(trimmed, 0) {
		return domain.QuestionCommentResult{}, apperror.New(apperror.CodeValidation, "comment contains invalid characters")
	}
	if utf8.RuneCountInString(trimmed) > domain.MaxRejectReasonRunes {
		return domain.QuestionCommentResult{}, apperror.New(apperror.CodeValidation, fmt.Sprintf("comment must be at most %d characters", domain.MaxRejectReasonRunes))
	}
	var commentPtr *string
	if trimmed != "" {
		commentPtr = &trimmed
	}
	if err := s.repository.SetQuestionComment(ctx, postingID, questionID, commentPtr); err != nil {
		return domain.QuestionCommentResult{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSPosting(postingID),
			cache.NSModeration(),
		)
	}
	s.log.WithContext(ctx).Info("admin question comment updated",
		logger.Op("moderation.comment_question"),
		logger.String("admin_id", adminID.String()),
		logger.String("job_posting_id", postingID.String()),
		logger.String("question_id", questionID.String()),
		logger.Int("comment_length", utf8.RuneCountInString(trimmed)),
	)
	return domain.QuestionCommentResult{QuestionID: questionID, AdminComment: commentPtr}, nil
}

func (s *Service) Approve(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID) (domain.ReviewPosting, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ReviewPosting{}, err
	}
	return s.decide(ctx, adminID, id, domain.PostingStatusOpen, nil)
}

func (s *Service) Reject(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, reason string) (domain.ReviewPosting, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ReviewPosting{}, err
	}
	reason, err := normalizeReason(reason)
	if err != nil {
		return domain.ReviewPosting{}, err
	}
	return s.decide(ctx, adminID, id, domain.PostingStatusRejected, &reason)
}

// decide applies the transition. When the posting is no longer pending, repeating the decision it
// already has succeeds with the current state, so a client retry after a lost response is safe.
func (s *Service) decide(ctx context.Context, adminID, id uuid.UUID, status domain.PostingStatus, reason *string) (domain.ReviewPosting, error) {
	// Capture the owner and title before the atomic transition; no storage reads are needed for mail or invalidation.
	var posting domain.ReviewPosting
	if s.notices != nil || s.cache != nil {
		var err error
		posting, err = s.repository.Get(ctx, id)
		if err != nil {
			return domain.ReviewPosting{}, err
		}
	}
	err := s.repository.Decide(ctx, id, status, reason)
	if err == nil {
		// Bump caches after commit and before s.review() so the post-write read sees fresh state.
		if s.cache != nil {
			ns := []string{
				cache.NSModeration(),
				cache.NSPosting(id),
				cache.NSAdminOverview(),
			}
			if status == domain.PostingStatusOpen {
				ns = append(ns, cache.NSJobBoard())
			}
			if posting.Recruiter.ID != uuid.Nil {
				ns = append(ns,
					cache.NSJobPostingOwner(posting.Recruiter.ID),
					cache.NSRecruiterOverview(posting.Recruiter.ID),
				)
			}
			s.cache.Bump(ns...)
		}
		// Log before re-reading: the decision is already committed, and a failed read followed by an
		// idempotent retry would otherwise leave it with no audit line at all.
		fields := []zap.Field{
			logger.Op("moderation.decide"),
			logger.String("admin_id", adminID.String()),
			logger.String("job_posting_id", id.String()),
			logger.String("status", string(status)),
		}
		if reason != nil {
			// The reason is typed by the Admin; only its length is logged.
			fields = append(fields, logger.Int("reason_length", utf8.RuneCountInString(*reason)))
		}
		s.log.WithContext(ctx).Info("job posting moderated", fields...)
		if s.notices != nil {
			s.notices.send(posting, status, reason)
		}
		return s.review(ctx, id)
	}
	if !errors.Is(err, domain.ErrNotPending) {
		return domain.ReviewPosting{}, err
	}
	posting, err = s.repository.Get(ctx, id)
	if err != nil {
		return domain.ReviewPosting{}, err
	}
	switch posting.Status {
	case status:
		return s.withText(ctx, posting)
	case domain.PostingStatusPending:
		if !posting.ReviewSubmitted {
			return domain.ReviewPosting{}, domain.ErrNotSubmitted
		}
		// Submitted and still pending: the repository decides under the posting lock and reports the bank
		// problems itself, so this is only a decision that was withdrawn between the two reads.
		return domain.ReviewPosting{}, domain.ErrNotPending
	default:
		return domain.ReviewPosting{}, domain.ErrNotPending
	}
}

func (s *Service) review(ctx context.Context, id uuid.UUID) (domain.ReviewPosting, error) {
	posting, err := s.repository.Get(ctx, id)
	if err != nil {
		return domain.ReviewPosting{}, err
	}
	return s.withText(ctx, posting)
}

// withText fills the JD the Admin reviews. A posting with a PDF gets a short-lived link to it plus
// its stored text; one with stored text but no file (an empty content_path) gets the text alone, with
// no link. Rows created before PDF upload hold a plain-text object, which is read back; older rows
// hold a full URL, which the Admin opens instead. A missing object leaves RawText null so the Admin
// still sees the rest of the posting and can reject it; any other storage failure fails the request.
func (s *Service) withText(ctx context.Context, posting domain.ReviewPosting) (domain.ReviewPosting, error) {
	if s.evaluation != nil {
		weights, err := s.evaluation.ModerationWeights(ctx, adminRole, posting.ID)
		if err != nil {
			return domain.ReviewPosting{}, err
		}
		weights.PostingStatus = string(posting.Status)
		posting.Evaluation = &weights
	}
	if posting.StoredText != nil {
		posting.RawText = posting.StoredText
		if posting.ContentPath == "" {
			return posting, nil
		}
		link, err := s.texts.PresignGet(ctx, posting.ContentPath, documentLinkTTL)
		if err != nil {
			return domain.ReviewPosting{}, apperror.Wrap(apperror.CodeInternal, "job posting file storage failed", err)
		}
		posting.DocumentURL, posting.DocumentExpiresAt = &link.URL, &link.ExpiresAt
		return posting, nil
	}
	if isWebURL(posting.ContentPath) {
		return posting, nil
	}
	text, err := s.readText(ctx, posting.ContentPath)
	if errors.Is(err, storage.ErrNotFound) || errors.Is(err, storage.ErrInvalidInput) {
		s.log.WithContext(ctx).Warn("job posting JD text not found",
			logger.Op("moderation.read_text"),
			logger.String("job_posting_id", posting.ID.String()),
		)
		return posting, nil
	}
	if err != nil {
		return domain.ReviewPosting{}, apperror.Wrap(apperror.CodeInternal, "job posting file storage failed", err)
	}
	posting.RawText = &text
	return posting, nil
}

func (s *Service) readText(ctx context.Context, key string) (string, error) {
	object, err := s.texts.Download(ctx, key)
	if err != nil {
		return "", err
	}
	defer func() { _ = object.Body.Close() }()
	text, err := io.ReadAll(io.LimitReader(object.Body, maxJDTextBytes+1))
	if err != nil {
		return "", err
	}
	if len(text) > maxJDTextBytes {
		return "", fmt.Errorf("stored JD text exceeds %d bytes", maxJDTextBytes)
	}
	return string(text), nil
}

func isWebURL(contentPath string) bool {
	u, err := url.Parse(contentPath)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}
