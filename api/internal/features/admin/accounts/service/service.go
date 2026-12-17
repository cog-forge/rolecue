package service

import (
	"context"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

// logLockDecision records an Admin lock decision. The reason is typed by the Admin, so only its length
// is logged. The Admin's own ID is not passed to this service, so the audit line names the target only.
func logLockDecision(ctx context.Context, targetID uuid.UUID, locking bool, result domain.Transition, request domain.LockRequest) {
	status := "unlocked"
	if locking {
		status = "locked"
	}
	fields := []zap.Field{
		logger.Op("admin.set_account_lock"),
		logger.String("target_user_id", targetID.String()),
		logger.String("to_status", status),
		logger.String("notification_status", result.Notification.Status),
	}
	if !result.Changed {
		logger.FromContext(ctx).Info("account lock unchanged", append(fields, logger.String("reason", "already_"+status))...)
		return
	}
	if locking {
		fields = append(fields, logger.Int("reason_length", utf8.RuneCountInString(request.Reason)))
		if request.ExpiresIn != nil {
			fields = append(fields, zap.Int64("expires_in", *request.ExpiresIn))
		}
	}
	logger.FromContext(ctx).Info("account lock changed", fields...)
}

type Repository interface {
	List(context.Context, domain.ListFilter) (domain.List, error)
	Get(context.Context, uuid.UUID) (domain.Account, error)
	WithAccountLock(context.Context, uuid.UUID, func(domain.Account) error) error
	AdjustWallet(context.Context, uuid.UUID, uuid.UUID, domain.WalletAdjustRequest) (domain.WalletAdjustResult, error)
	UpdateUserConfig(context.Context, uuid.UUID, uuid.UUID, domain.UserConfigRequest) (domain.Account, error)
	ListAuditLogs(context.Context, uuid.UUID) ([]domain.AuditLogEntry, error)
	// RecordLockAudit writes the audit row of a lock or unlock the identity service confirmed.
	RecordLockAudit(ctx context.Context, actorAdminID, targetUserID uuid.UUID, locking bool, reason string) error
}

type AuthAdmin interface {
	SetLock(context.Context, string, uuid.UUID, bool, bool, domain.LockRequest) (domain.Transition, error)
}

// EntitlementInvalidator drops cached entitlement values for one user (or all users when uuid.Nil).
type EntitlementInvalidator interface {
	Invalidate(userID uuid.UUID)
}

// EntitlementReader returns the effective integer entitlement of a user and where it came from.
type EntitlementReader interface {
	Int(ctx context.Context, userID uuid.UUID, key string) (int64, string, error)
}

// questionBankLimitKey is the entitlement the question bank enforces: overrides, plan and defaults, plus the
// questions the Recruiter bought.
const questionBankLimitKey = "qbank.max_active_questions"

type Service struct {
	repository   Repository
	auth         AuthAdmin
	cache        cache.Store
	entitlements EntitlementInvalidator
}

// SetCache installs the optional cache store; nil disables caching.
func (s *Service) SetCache(c cache.Store) { s.cache = c }

// SetEntitlementInvalidator installs the optional qbank2 entitlements invalidator.
func (s *Service) SetEntitlementInvalidator(inv EntitlementInvalidator) { s.entitlements = inv }

func New(repository Repository, auth AuthAdmin) *Service {
	return &Service{repository: repository, auth: auth}
}

func (s *Service) List(ctx context.Context, filter domain.ListFilter) (domain.List, error) {
	filter.Search = strings.TrimSpace(filter.Search)
	if utf8.RuneCountInString(filter.Search) > 500 || filter.Limit < 1 || filter.Limit > 100 || filter.Offset < 0 {
		return domain.List{}, apperror.New(apperror.CodeValidation, "invalid account search or pagination")
	}
	if filter.Filter == "" {
		filter.Filter = "all"
	}
	switch filter.Filter {
	case "all", "locked", "candidate", "recruiter", "admin":
	default:
		return domain.List{}, apperror.New(apperror.CodeValidation, "invalid account filter")
	}
	switch filter.Role {
	case "", "all", "candidate", "recruiter", "admin":
	default:
		return domain.List{}, apperror.New(apperror.CodeValidation, "invalid role filter")
	}
	switch filter.Status {
	case "", "all", "active", "locked":
	default:
		return domain.List{}, apperror.New(apperror.CodeValidation, "invalid status filter")
	}
	return s.repository.List(ctx, filter)
}

const (
	maxSingleCoinAdjustment = 1_000_000
	minQuestionBankLimit    = 1
	maxQuestionBankLimit    = 50_000
)

func (s *Service) AdjustWallet(ctx context.Context, actorAdminID, targetUserID uuid.UUID, req domain.WalletAdjustRequest) (domain.WalletAdjustResult, error) {
	if actorAdminID == uuid.Nil || targetUserID == uuid.Nil {
		return domain.WalletAdjustResult{}, apperror.New(apperror.CodeValidation, "invalid account ID")
	}
	if actorAdminID == targetUserID {
		return domain.WalletAdjustResult{}, apperror.New(apperror.CodeForbidden, "administrators cannot adjust their own wallet")
	}
	if req.Delta == 0 || req.Delta > maxSingleCoinAdjustment || req.Delta < -maxSingleCoinAdjustment {
		return domain.WalletAdjustResult{}, apperror.New(apperror.CodeValidation, "coin adjustment must be non-zero and within ±1,000,000")
	}
	req.Reason = strings.TrimSpace(textsafe.Clean(req.Reason))
	reasonLen := utf8.RuneCountInString(req.Reason)
	if reasonLen < 3 || reasonLen > 255 {
		return domain.WalletAdjustResult{}, apperror.New(apperror.CodeValidation, "enter a reason between 3 and 255 characters")
	}
	req.IdempotencyKey = strings.TrimSpace(req.IdempotencyKey)
	if req.IdempotencyKey == "" || len(req.IdempotencyKey) > 64 {
		return domain.WalletAdjustResult{}, apperror.New(apperror.CodeValidation, "idempotency_key is required")
	}
	return s.repository.AdjustWallet(ctx, actorAdminID, targetUserID, req)
}

func (s *Service) UpdateConfig(ctx context.Context, actorAdminID, targetUserID uuid.UUID, req domain.UserConfigRequest) (domain.Account, error) {
	if actorAdminID == uuid.Nil || targetUserID == uuid.Nil {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "invalid account ID")
	}
	if req.QuestionBankLimit != nil && (*req.QuestionBankLimit < bizsettings.ReusableQuestionBankLimitBound.Min || *req.QuestionBankLimit > bizsettings.ReusableQuestionBankLimitBound.Max) {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "question_bank_limit must be between 1 and 50,000 (or null for default)")
	}
	if req.MaxActiveJobPostings != nil && (*req.MaxActiveJobPostings < bizsettings.MaxActiveJobPostingsBound.Min || *req.MaxActiveJobPostings > bizsettings.MaxActiveJobPostingsBound.Max) {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "max_active_job_postings must be between 1 and 1,000 (or null for default)")
	}
	if req.InterviewSlotPriceCoins != nil && (*req.InterviewSlotPriceCoins < bizsettings.SlotPriceBound.Min || *req.InterviewSlotPriceCoins > bizsettings.SlotPriceBound.Max) {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "interview_slot_price_coins must be between 1 and 1,000 (or null for default)")
	}
	if req.PracticePriceCoins != nil && (*req.PracticePriceCoins < bizsettings.PracticePriceBound.Min || *req.PracticePriceCoins > bizsettings.PracticePriceBound.Max) {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "practice_price_coins must be between 0 and 1,000 (or null for default)")
	}
	if req.DailyAIActionsLimit != nil && (*req.DailyAIActionsLimit < bizsettings.DailyAIActionsLimitBound.Min || *req.DailyAIActionsLimit > bizsettings.DailyAIActionsLimitBound.Max) {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "daily_ai_actions_limit must be between 1 and 10,000 (or null for default)")
	}
	if req.PlanTier != nil {
		tier := strings.TrimSpace(*req.PlanTier)
		if tier == "" {
			req.PlanTier = nil
		} else {
			switch tier {
			case "starter", "growth", "enterprise", "scholarship", "vip":
				req.PlanTier = &tier
			default:
				return domain.Account{}, apperror.New(apperror.CodeValidation, "invalid plan_tier")
			}
		}
	}
	req.Reason = strings.TrimSpace(textsafe.Clean(req.Reason))
	if req.Reason == "" {
		req.Reason = "Admin per-user configuration override"
	}
	if utf8.RuneCountInString(req.Reason) > 255 {
		return domain.Account{}, apperror.New(apperror.CodeValidation, "reason must be 255 characters or fewer")
	}
	acc, err := s.repository.UpdateUserConfig(ctx, actorAdminID, targetUserID, req)
	if err != nil {
		return domain.Account{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSQBankOwner(targetUserID),
			cache.NSJobPostingOwner(targetUserID),
		)
	}
	if s.entitlements != nil {
		s.entitlements.Invalidate(targetUserID)
	}
	return acc, nil
}

func (s *Service) Get(ctx context.Context, id uuid.UUID) (domain.Account, error) {
	account, err := s.repository.Get(ctx, id)
	if err != nil {
		return account, err
	}
	// The query knows only user_configs and the system default. The limit the bank enforces also counts
	// entitlement overrides, the plan and purchased capacity, so the detail asks for that one.
	if reader, ok := s.entitlements.(EntitlementReader); ok {
		if limit, _, err := reader.Int(ctx, id, questionBankLimitKey); err == nil && limit > 0 && limit <= math.MaxInt32 {
			account.QuestionBankLimit = int32(limit)
		}
	}
	return account, nil
}

func (s *Service) ListAuditLogs(ctx context.Context, targetUserID uuid.UUID) ([]domain.AuditLogEntry, error) {
	if targetUserID == uuid.Nil {
		return nil, apperror.New(apperror.CodeValidation, "invalid account ID")
	}
	return s.repository.ListAuditLogs(ctx, targetUserID)
}

func (s *Service) SetLock(ctx context.Context, actorAdminID uuid.UUID, cookie string, id uuid.UUID, locking bool, request domain.LockRequest) (domain.Transition, error) {
	if locking {
		request.Reason = strings.TrimSpace(request.Reason)
		if request.Reason == "" || utf8.RuneCountInString(request.Reason) > 500 {
			return domain.Transition{}, apperror.New(apperror.CodeValidation, "enter a user-visible reason between 1 and 500 characters")
		}
		// Expiry must fit the API's RFC3339 timestamp contract.
		if request.ExpiresIn != nil && (*request.ExpiresIn <= 0 || *request.ExpiresIn > time.Date(9999, 12, 31, 23, 59, 59, 0, time.UTC).Unix()-time.Now().Unix()) {
			return domain.Transition{}, apperror.New(apperror.CodeValidation, "choose a valid positive lock duration")
		}
	}
	// Cached session checks are dropped even when the change fails part way: the auth service may have
	// revoked the sessions already.
	if s.cache != nil {
		defer s.cache.Bump(cache.NSSessions())
	}
	var result domain.Transition
	err := s.repository.WithAccountLock(ctx, id, func(account domain.Account) error {
		if account.Role != "candidate" && account.Role != "recruiter" {
			return apperror.New(apperror.CodeForbidden, "only Candidate and Recruiter accounts can be locked or unlocked")
		}
		current := account.Locked(time.Now())
		result = domain.Transition{User: account, Notification: domain.Notification{Status: "not-needed"}}
		if current == locking && (locking || !account.IsLocked) {
			return nil
		}
		updated, err := s.auth.SetLock(ctx, cookie, id, locking, current != locking, request)
		if err != nil {
			return err
		}
		// Better Auth confirms only identity and lock fields. Keep the limits, prices and balances loaded
		// under the lock, or the response carries zeroes the Admin UI rejects as invalid.
		confirmed := updated.User
		account.Name, account.Email, account.Image, account.Role = confirmed.Name, confirmed.Email, confirmed.Image, confirmed.Role
		account.EmailVerified, account.IsLocked = confirmed.EmailVerified, confirmed.IsLocked
		account.LockReason, account.LockExpiresAt, account.UpdatedAt = confirmed.LockReason, confirmed.LockExpiresAt, confirmed.UpdatedAt
		updated.User = account
		result = updated
		result.Changed = true
		return nil
	})
	if err != nil {
		return result, err
	}
	if result.Changed && s.cache != nil {
		s.cache.Bump(cache.NSJobBoard(), cache.NSAdminOverview())
	}
	if result.Changed {
		// The change is confirmed and cannot be undone here, so a failed audit write is logged, not returned.
		if err := s.repository.RecordLockAudit(ctx, actorAdminID, id, locking, request.Reason); err != nil {
			logger.FromContext(ctx).Error("account lock audit could not be written", logger.Op("accounts.set_lock"),
				logger.String("user_id", id.String()), logger.Error(err))
		}
	}
	logLockDecision(ctx, id, locking, result, request)
	return result, nil
}
