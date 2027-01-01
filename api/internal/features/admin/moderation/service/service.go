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
	Decide(ctx context.Context, id uuid.UUID, decision domain.Decision) error
	// SaveAIReview stores a review under the submission the AI read and returns when it was stored.
	SaveAIReview(ctx context.Context, postingID uuid.UUID, submissionCount int32, adminID uuid.UUID, review domain.AIReviewSummary) (time.Time, error)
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

// AIReviewer checks a posting against the Job Posting Policy. language ("en" or "vi") is the language the
// summary and the suggestions are written in.
type AIReviewer interface {
	Review(ctx context.Context, posting domain.ReviewPosting, language string) (domain.AIReviewSummary, error)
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

// ReviewWithAI runs an AI review of the posting and keeps it with the submission it read. It only advises: a
// failure here never stops the Admin from deciding.
func (s *Service) ReviewWithAI(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, language string) (domain.AIReviewSummary, error) {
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
	summary, err := s.reviewer.Review(ctx, posting, language)
	if err != nil {
		s.log.WithContext(ctx).Warn("admin ai review failed", logger.Op("moderation.ai_review"), logger.String("job_posting_id", id.String()), logger.Cause(err))
		return domain.AIReviewSummary{}, apperror.New(apperror.CodeInternal, "AI review could not be generated right now. Please try again.")
	}
	summary.CreatedAt = s.storeAIReview(ctx, adminID, posting, summary)
	return summary, nil
}

// storeAIReview stores the review and returns its time. The Admin gets the review even when it could not be
// stored; it is then only missing from the next read of the posting.
//
// Only a review of a posting that waits for a decision is stored. A withdrawn or rejected posting keeps its
// submission_count while the Recruiter edits it, so a review of it would be filed under a submission whose
// content the AI did not read. No cache holds ai_review (the queue rows do not carry it), so none is bumped.
func (s *Service) storeAIReview(ctx context.Context, adminID uuid.UUID, posting domain.ReviewPosting, review domain.AIReviewSummary) time.Time {
	if posting.Status != domain.PostingStatusPending || !posting.ReviewSubmitted {
		return time.Now()
	}
	createdAt, err := s.repository.SaveAIReview(ctx, posting.ID, posting.SubmissionCount, adminID, review)
	if err != nil {
		s.log.WithContext(ctx).Warn("admin ai review could not be stored", logger.Op("moderation.store_ai_review"),
			logger.String("job_posting_id", posting.ID.String()), logger.Cause(err))
		return time.Now()
	}
	return createdAt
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

func (s *Service) Approve(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, submission int32) (domain.ReviewPosting, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ReviewPosting{}, err
	}
	return s.decide(ctx, id, domain.Decision{AdminID: adminID, Status: domain.PostingStatusOpen, SubmissionCount: submission})
}

// Reject sends the posting back with a reason and the Job Posting Policy rules it breaks, at least one.
func (s *Service) Reject(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, submission int32, reason string, ruleIDs []string) (domain.ReviewPosting, error) {
	if err := requireAdmin(role); err != nil {
		return domain.ReviewPosting{}, err
	}
	reason, ruleIDs, err := normalizeRejection(reason, ruleIDs)
	if err != nil {
		return domain.ReviewPosting{}, err
	}
	return s.decide(ctx, id, domain.Decision{AdminID: adminID, Status: domain.PostingStatusRejected, SubmissionCount: submission, Reason: &reason, RuleIDs: ruleIDs})
}

// decide applies the transition. When the posting is no longer pending, repeating the decision it
// already has succeeds with the current state, so a client retry after a lost response is safe.
func (s *Service) decide(ctx context.Context, id uuid.UUID, decision domain.Decision) (domain.ReviewPosting, error) {
	// Capture the owner and title before the atomic transition; no storage reads are needed for mail or invalidation.
	var posting domain.ReviewPosting
	if s.notices != nil || s.cache != nil {
		var err error
		posting, err = s.repository.Get(ctx, id)
		if err != nil {
			return domain.ReviewPosting{}, err
		}
	}
	err := s.repository.Decide(ctx, id, decision)
	if err == nil {
		// Bump caches after commit and before s.review() so the post-write read sees fresh state.
		if s.cache != nil {
			ns := []string{
				cache.NSModeration(),
				cache.NSPosting(id),
				cache.NSAdminOverview(),
			}
			if decision.Status == domain.PostingStatusOpen {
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
			logger.String("admin_id", decision.AdminID.String()),
			logger.String("job_posting_id", id.String()),
			logger.String("status", string(decision.Status)),
		}
		if decision.Reason != nil {
			// The reason is typed by the Admin; only its length is logged. The rule IDs are fixed values.
			fields = append(fields, logger.Int("reason_length", utf8.RuneCountInString(*decision.Reason)),
				zap.Strings("rule_ids", decision.RuleIDs))
		}
		s.log.WithContext(ctx).Info("job posting moderated", fields...)
		if s.notices != nil {
			s.notices.send(posting, decision)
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
	case decision.Status:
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
