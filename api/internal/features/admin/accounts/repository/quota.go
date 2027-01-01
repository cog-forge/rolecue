package repository

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const postings = "max_active_job_postings"
const dailyAI = "daily_ai_actions_limit"

func quotaLimits(a domain.Account) map[string]int32 {
	m := map[string]int32{}
	if a.Role == "recruiter" {
		m[postings] = a.MaxActiveJobPostingsLimit
	}
	if a.Role == "candidate" || a.Role == "recruiter" {
		m[dailyAI] = a.DailyAIActionsLimit
	}
	return m
}

func checkIncrease(a domain.Account, key string, value int32) error {
	current, ok := quotaLimits(a)[key]
	maxValue := bizsettings.DailyAIActionsLimitBound.Max
	if key == postings {
		maxValue = bizsettings.MaxActiveJobPostingsBound.Max
	}
	if !ok {
		return apperror.Invalid("invalid quota increase", apperror.Field("key", apperror.ReasonInvalid))
	}
	if value <= current || value > maxValue {
		return apperror.Invalid("invalid quota increase", apperror.OutOfRange("value", int(current)+1, int(maxValue)))
	}
	return nil
}

func (r *Repository) Quotas(ctx context.Context, user uuid.UUID) (domain.QuotaList, error) {
	out := domain.QuotaList{Requests: []domain.QuotaRequest{}}
	a, err := r.Get(ctx, user)
	if err != nil {
		return out, err
	}
	out.Limits = quotaLimits(a)
	rows, err := r.queries.QuotaHistory(ctx, user)
	if err != nil {
		return out, persistenceError(err)
	}
	for _, v := range rows {
		out.Requests = append(out.Requests, domain.QuotaRequest{
			ID:        v.ID,
			Key:       v.QuotaKey,
			Current:   v.Previous,
			Requested: v.Requested,
			Reason:    v.Reason,
			Created:   v.CreatedAt.Time,
			Status:    v.Status,
			Approved:  v.Approved,
			Note:      v.Note,
		})
	}
	return out, nil
}

func (r *Repository) PendingQuotas(ctx context.Context) (domain.QuotaList, error) {
	out := domain.QuotaList{Requests: []domain.QuotaRequest{}}
	rows, err := r.queries.PendingQuotas(ctx)
	if err != nil {
		return out, persistenceError(err)
	}
	for _, v := range rows {
		out.Requests = append(out.Requests, domain.QuotaRequest{
			ID:        v.ID,
			Key:       v.QuotaKey,
			Email:     v.Email,
			Current:   v.CurrentValue,
			Requested: v.Requested,
			Reason:    v.Reason,
			Created:   v.CreatedAt.Time,
			Status:    "pending",
		})
	}
	return out, nil
}

func lockedAccount(ctx context.Context, q *Queries, user uuid.UUID) (domain.Account, error) {
	if err := q.AcquireAccountRequestLock(ctx, "rolecue-account-lock:"+user.String()); err != nil {
		return domain.Account{}, persistenceError(err)
	}
	return getAccount(ctx, q, user)
}

func (r *Repository) RequestQuota(ctx context.Context, user uuid.UUID, in domain.QuotaInput) (uuid.UUID, error) {
	in.Reason = strings.TrimSpace(in.Reason)
	if in.Reason == "" {
		return uuid.Nil, apperror.Invalid("provide a reason up to 500 characters", apperror.Field("reason", apperror.ReasonRequired))
	}
	if utf8.RuneCountInString(in.Reason) > 500 {
		return uuid.Nil, apperror.Invalid("provide a reason up to 500 characters", apperror.TooLong("reason", 500))
	}
	if !textsafe.Meaningful(in.Reason, textsafe.MinReasonRunes) {
		return uuid.Nil, apperror.Invalid("write a reason an administrator can act on, at least 5 characters", apperror.TooShort("reason", textsafe.MinReasonRunes))
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return uuid.Nil, persistenceError(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	a, err := lockedAccount(ctx, New(tx), user)
	if err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err = tx.QueryRow(ctx, "SELECT id FROM quota_requests WHERE user_id=$1 AND quota_key=$2 AND status='pending'", user, in.Key).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, persistenceError(err)
	}
	if err = checkIncrease(a, in.Key, in.Value); err != nil {
		return uuid.Nil, err
	}
	var count int
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM quota_requests WHERE user_id=$1 AND created_at>now()-interval '1 hour'", user).Scan(&count); err != nil {
		return uuid.Nil, persistenceError(err)
	}
	if count >= 10 {
		return uuid.Nil, apperror.New(apperror.CodeRateLimited, "too many requests")
	}
	err = tx.QueryRow(ctx, "INSERT INTO quota_requests(user_id,quota_key,previous,requested,reason) VALUES($1,$2,$3,$4,$5) RETURNING id", user, in.Key, quotaLimits(a)[in.Key], in.Value, in.Reason).Scan(&id)
	if err != nil {
		return uuid.Nil, persistenceError(err)
	}
	if err = tx.Commit(ctx); err != nil {
		return uuid.Nil, persistenceError(err)
	}
	if r.quotaEvent != nil {
		r.quotaEvent(ctx, user, "pending")
	}
	return id, nil
}

func (r *Repository) DecideQuota(ctx context.Context, admin, id uuid.UUID, d domain.Decision) error {
	d.Note = strings.TrimSpace(d.Note)
	if d.Approve == nil || (!*d.Approve && d.Note == "") || utf8.RuneCountInString(d.Note) > 500 {
		return apperror.New(apperror.CodeValidation, "invalid decision or note")
	}
	if !*d.Approve && !textsafe.Meaningful(d.Note, textsafe.MinReasonRunes) {
		return apperror.New(apperror.CodeValidation, "write a reason the user can understand, at least 5 characters")
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return persistenceError(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	var user uuid.UUID
	var key string
	err = tx.QueryRow(ctx, "SELECT user_id,quota_key FROM quota_requests WHERE id=$1 AND status='pending' FOR UPDATE", id).Scan(&user, &key)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.CodeValidation, "request is not pending")
	}
	if err != nil {
		return persistenceError(err)
	}
	status := "rejected"
	var approved *int32
	if *d.Approve {
		q := New(tx)
		a, e := lockedAccount(ctx, q, user)
		if e != nil {
			return e
		}
		if e = checkIncrease(a, key, d.Value); e != nil {
			return e
		}
		req := domain.UserConfigRequest{
			QuestionBankLimit:       a.QuestionBankCustomLimit,
			MaxActiveJobPostings:    a.MaxActiveJobPostingsCustom,
			InterviewSlotPriceCoins: a.InterviewSlotPriceCustom,
			PracticePriceCoins:      a.PracticePriceCustom,
			DailyAIActionsLimit:     a.DailyAIActionsCustom,
			PlanTier:                a.PlanTier,
			FeatureFlags:            a.FeatureFlags,
			Reason:                  "Approved quota request " + id.String(),
		}
		approved = &d.Value
		if key == postings {
			req.MaxActiveJobPostings = approved
		} else {
			req.DailyAIActionsLimit = approved
		}
		if _, e = writeConfig(ctx, q, admin, user, a, req); e != nil {
			return e
		}
		status = "approved"
	}
	if _, err = tx.Exec(ctx, "UPDATE quota_requests SET status=$2,approved=$3,note=$4,decided_by=$5,decided_at=now() WHERE id=$1", id, status, approved, d.Note, admin); err != nil {
		return persistenceError(err)
	}
	if err = tx.Commit(ctx); err != nil {
		return persistenceError(err)
	}
	if r.quotaEvent != nil {
		r.quotaEvent(ctx, user, status)
	}
	return nil
}

// SetQuotaEvent registers a post-commit hook. Duplicate submissions never trigger it.
func (r *Repository) SetQuotaEvent(fn func(context.Context, uuid.UUID, string)) { r.quotaEvent = fn }
