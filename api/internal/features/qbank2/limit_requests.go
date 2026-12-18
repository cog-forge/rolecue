package qbank2

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Limit requests: a recruiter asks for a higher Question Bank limit and an Admin decides. Approving grants the
// account an override of the limit (with the request as its reason), so the normal entitlement chain applies.

const (
	RequestPending   = "pending"
	RequestApproved  = "approved"
	RequestRejected  = "rejected"
	RequestCancelled = "cancelled"
)

// requestableKeys are the limits a recruiter may ask to raise.
var requestableKeys = map[string]bool{KeyMaxActive: true}

// LimitRequest is one request, as the recruiter and the Admin see it.
type LimitRequest struct {
	ID             uuid.UUID  `json:"id" format:"uuid"`
	OwnerID        uuid.UUID  `json:"owner_id" format:"uuid"`
	OwnerName      string     `json:"owner_name,omitempty"`
	OwnerEmail     string     `json:"owner_email,omitempty"`
	Key            string     `json:"key"`
	CurrentLimit   int        `json:"current_limit"`
	RequestedValue int        `json:"requested_value"`
	Reason         string     `json:"reason"`
	Status         string     `json:"status"`
	GrantedValue   *int       `json:"granted_value"`
	DecisionNote   *string    `json:"decision_note"`
	DecidedAt      *time.Time `json:"decided_at"`
	CreatedAt      time.Time  `json:"created_at"`
	// Usage is how many the account holds now (only filled for the Admin list).
	Usage *int `json:"usage,omitempty"`
}

const limitRequestCols = `r.id, r.owner_id, u.name, u.email, r.key, r.current_limit, r.requested_value, r.reason,
	r.status, r.granted_value, r.decision_note, r.decided_at, r.created_at`

func scanLimitRequest(row pgx.Row) (LimitRequest, error) {
	var r LimitRequest
	err := row.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.OwnerEmail, &r.Key, &r.CurrentLimit, &r.RequestedValue, &r.Reason,
		&r.Status, &r.GrantedValue, &r.DecisionNote, &r.DecidedAt, &r.CreatedAt)
	return r, err
}

// ReasonNotAboveLimit: a limit request must ask for more than the current limit (params: current).
const ReasonNotAboveLimit = "not_above_current"

func cleanText(v string, min, max int, field, what string) (string, error) {
	v = strings.TrimSpace(textsafe.Clean(v))
	n := utf8.RuneCountInString(v)
	switch {
	case n == 0 && min > 0:
		return "", refuse(what, apperror.Field(field, apperror.ReasonRequired))
	case n < min:
		return "", refuse(what, apperror.TooShort(field, min))
	case n > max:
		return "", refuse(what, apperror.TooLong(field, max))
	}
	return v, nil
}

// RequestLimit files a request to raise a limit. One request per limit can be open at a time.
func (s *Service) RequestLimit(ctx context.Context, owner uuid.UUID, role, key string, value int, reason string) (LimitRequest, error) {
	if err := requireRecruiter(role); err != nil {
		return LimitRequest{}, err
	}
	if !requestableKeys[key] {
		return LimitRequest{}, refuse("this limit cannot be requested", apperror.Field("key", apperror.ReasonInvalid))
	}
	reason, err := cleanText(reason, 3, 500, "reason", "say why you need more, in 3 to 500 characters")
	if err != nil {
		return LimitRequest{}, err
	}
	current, _, err := s.Ents.Int(ctx, owner, key)
	if err != nil {
		return LimitRequest{}, err
	}
	if int64(value) <= current {
		return LimitRequest{}, refuse("ask for more than your current limit",
			apperror.FieldIssue{Field: "value", Reason: ReasonNotAboveLimit, Params: map[string]int{"current": int(current)}})
	}
	defs, err := s.Ents.Definitions(ctx)
	if err != nil {
		return LimitRequest{}, err
	}
	for _, d := range defs {
		if d.Key == key && d.MaxValue != nil && int32(value) > *d.MaxValue {
			return LimitRequest{}, refuse("that is above the highest value this limit allows",
				apperror.FieldIssue{Field: "value", Reason: apperror.ReasonOutOfRange, Params: map[string]int{"min": int(current) + 1, "max": int(*d.MaxValue)}})
		}
	}
	var id uuid.UUID
	err = s.pool.QueryRow(ctx, `INSERT INTO public.bank_limit_requests (owner_id, key, current_limit, requested_value, reason)
		VALUES ($1,$2,$3,$4,$5) RETURNING id`, owner, key, current, value, reason).Scan(&id)
	if isUniqueViolation(err) {
		return LimitRequest{}, apperror.New(apperror.CodeLimitRequestOpen, "you already have an open request for this limit")
	}
	if err != nil {
		return LimitRequest{}, err
	}
	s.bumpOwner(owner, false)
	return s.getLimitRequest(ctx, id)
}

func (s *Service) getLimitRequest(ctx context.Context, id uuid.UUID) (LimitRequest, error) {
	r, err := scanLimitRequest(s.pool.QueryRow(ctx, `SELECT `+limitRequestCols+`
		FROM public.bank_limit_requests r JOIN public.users u ON u.id = r.owner_id WHERE r.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return LimitRequest{}, apperror.New(apperror.CodeLimitRequestNotFound, "request not found")
	}
	return r, err
}

// MyLimitRequests lists the recruiter's own requests, newest first.
func (s *Service) MyLimitRequests(ctx context.Context, owner uuid.UUID, role string) ([]LimitRequest, error) {
	if err := requireRecruiter(role); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `SELECT `+limitRequestCols+`
		FROM public.bank_limit_requests r JOIN public.users u ON u.id = r.owner_id
		WHERE r.owner_id = $1 ORDER BY r.created_at DESC LIMIT 20`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LimitRequest{}
	for rows.Next() {
		r, err := scanLimitRequest(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// CancelLimitRequest withdraws the recruiter's own open request.
func (s *Service) CancelLimitRequest(ctx context.Context, owner uuid.UUID, role string, id uuid.UUID) (LimitRequest, error) {
	if err := requireRecruiter(role); err != nil {
		return LimitRequest{}, err
	}
	tag, err := s.pool.Exec(ctx, `UPDATE public.bank_limit_requests SET status = 'cancelled', decided_at = now()
		WHERE id = $1 AND owner_id = $2 AND status = 'pending'`, id, owner)
	if err != nil {
		return LimitRequest{}, err
	}
	r, err := s.getLimitRequest(ctx, id)
	if err != nil || r.OwnerID != owner {
		return LimitRequest{}, apperror.New(apperror.CodeLimitRequestNotFound, "request not found")
	}
	if tag.RowsAffected() == 0 {
		return LimitRequest{}, apperror.New(apperror.CodeLimitRequestDecided, "this request has already been decided")
	}
	s.bumpOwner(owner, false)
	return r, nil
}

// AdminLimitRequests lists requests for the Admin, filtered by status ("" means all), oldest open first.
func (s *Service) AdminLimitRequests(ctx context.Context, role, status string, limit, offset int) ([]LimitRequest, int, error) {
	if err := requireAdmin(role); err != nil {
		return nil, 0, err
	}
	switch status {
	case "", RequestPending, RequestApproved, RequestRejected, RequestCancelled:
	default:
		return nil, 0, invalid("unknown status")
	}
	if limit <= 0 || limit > 100 {
		limit = 25
	}
	if offset < 0 {
		offset = 0
	}
	var total int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM public.bank_limit_requests WHERE ($1 = '' OR status = $1)`, status).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.pool.Query(ctx, `SELECT `+limitRequestCols+`,
		(SELECT count(*)::int FROM public.reusable_questions q WHERE q.owner_id = r.owner_id AND q.is_active)
		FROM public.bank_limit_requests r JOIN public.users u ON u.id = r.owner_id
		WHERE ($1 = '' OR r.status = $1)
		ORDER BY (r.status = 'pending') DESC,
		         CASE WHEN r.status = 'pending' THEN r.created_at END ASC,
		         r.created_at DESC
		LIMIT $2 OFFSET $3`, status, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []LimitRequest{}
	for rows.Next() {
		var r LimitRequest
		var usage int
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.OwnerEmail, &r.Key, &r.CurrentLimit, &r.RequestedValue, &r.Reason,
			&r.Status, &r.GrantedValue, &r.DecisionNote, &r.DecidedAt, &r.CreatedAt, &usage); err != nil {
			return nil, 0, err
		}
		r.Usage = &usage
		out = append(out, r)
	}
	return out, total, rows.Err()
}

// DecideLimitRequest approves (optionally with a different value than asked) or rejects an open request.
// Approving sets the account's override of the limit, so every screen and check sees it at once.
func (s *Service) DecideLimitRequest(ctx context.Context, adminID uuid.UUID, role string, id uuid.UUID, approve bool, granted *int, note string) (LimitRequest, error) {
	if err := requireAdmin(role); err != nil {
		return LimitRequest{}, err
	}
	note = strings.TrimSpace(textsafe.Clean(note))
	if utf8.RuneCountInString(note) > 500 {
		return LimitRequest{}, refuse("the note is limited to 500 characters", apperror.TooLong("note", 500))
	}
	if !approve && note == "" {
		return LimitRequest{}, refuse("say why the request is declined", apperror.Field("note", apperror.ReasonRequired))
	}
	req, err := s.getLimitRequest(ctx, id)
	if err != nil {
		return LimitRequest{}, err
	}
	if req.Status != RequestPending {
		return LimitRequest{}, apperror.New(apperror.CodeLimitRequestDecided, "this request has already been decided")
	}
	value := req.RequestedValue
	if granted != nil {
		value = *granted
	}
	if approve && value <= 0 {
		return LimitRequest{}, refuse("the granted limit must be above zero", apperror.Field("granted_value", apperror.ReasonOutOfRange))
	}
	// Claim the request first so two Admins cannot both decide it.
	var claimed bool
	status := RequestRejected
	var gv *int
	if approve {
		status = RequestApproved
		gv = &value
	}
	var nullNote *string
	if note != "" {
		nullNote = &note
	}
	if err := s.pool.QueryRow(ctx, `UPDATE public.bank_limit_requests
		SET status = $2, granted_value = $3, decision_note = $4, decided_by = $5, decided_at = now()
		WHERE id = $1 AND status = 'pending' RETURNING true`, id, status, gv, nullNote, adminID).Scan(&claimed); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return LimitRequest{}, apperror.New(apperror.CodeLimitRequestDecided, "this request has already been decided")
		}
		return LimitRequest{}, err
	}
	if approve {
		reason := "approved limit request"
		if note != "" {
			reason = "limit request: " + note
			if utf8.RuneCountInString(reason) > 300 {
				reason = string([]rune(reason)[:300])
			}
		}
		if err := s.Ents.SetOverride(ctx, adminID, req.OwnerID, req.Key, float64(value), reason, nil); err != nil {
			// Put the request back so it can be decided again.
			_, _ = s.pool.Exec(ctx, `UPDATE public.bank_limit_requests SET status = 'pending', granted_value = NULL,
				decision_note = NULL, decided_by = NULL, decided_at = NULL WHERE id = $1`, id)
			return LimitRequest{}, err
		}
	}
	if s.cache != nil {
		s.cache.Bump(cache.NSQBankGlobal(), cache.NSQBankOwner(req.OwnerID))
	}
	return s.getLimitRequest(ctx, id)
}
