package service

import (
	"context"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type accountRepository struct {
	account    domain.Account
	lockAudits []bool
}

func (r *accountRepository) List(context.Context, domain.ListFilter) (domain.List, error) {
	return domain.List{}, nil
}
func (r *accountRepository) Get(context.Context, uuid.UUID) (domain.Account, error) {
	return r.account, nil
}
func (r *accountRepository) WithAccountLock(_ context.Context, _ uuid.UUID, fn func(domain.Account) error) error {
	return fn(r.account)
}
func (r *accountRepository) AdjustWallet(_ context.Context, _, _ uuid.UUID, req domain.WalletAdjustRequest) (domain.WalletAdjustResult, error) {
	r.account.CoinBalance += req.Delta
	return domain.WalletAdjustResult{User: r.account, TransactionID: uuid.New(), Delta: req.Delta}, nil
}
func (r *accountRepository) UpdateUserConfig(_ context.Context, _, _ uuid.UUID, req domain.UserConfigRequest) (domain.Account, error) {
	r.account.QuestionBankCustomLimit = req.QuestionBankLimit
	if req.QuestionBankLimit != nil {
		r.account.QuestionBankLimit = *req.QuestionBankLimit
	} else {
		r.account.QuestionBankLimit = 100
	}
	return r.account, nil
}
func (r *accountRepository) RecordLockAudit(_ context.Context, _, _ uuid.UUID, locking bool, _ string) error {
	r.lockAudits = append(r.lockAudits, locking)
	return nil
}
func (r *accountRepository) ListAuditLogs(context.Context, uuid.UUID) ([]domain.AuditLogEntry, error) {
	return []domain.AuditLogEntry{}, nil
}

type authAdmin struct {
	repo  *accountRepository
	calls int
	input domain.LockRequest
	mail  *notifications
}

func (a *authAdmin) SetLock(_ context.Context, _ string, _ uuid.UUID, locking, notify bool, input domain.LockRequest) (domain.Transition, error) {
	a.calls++
	a.input = input
	a.repo.account.IsLocked = locking
	if locking {
		a.repo.account.LockReason = &input.Reason
		a.repo.account.LockExpiresAt = nil
		if input.ExpiresIn != nil {
			expiry := time.Now().Add(time.Duration(*input.ExpiresIn) * time.Second)
			a.repo.account.LockExpiresAt = &expiry
		}
	} else {
		a.repo.account.LockExpiresAt = nil
		a.repo.account.LockReason = nil
	}
	status := "not-needed"
	if notify {
		a.mail.calls++
		a.mail.reason = input.Reason
		status = "accepted"
		if a.mail.fail {
			status = "failed"
		}
	}
	return domain.Transition{User: a.repo.account, Notification: domain.Notification{Status: status}}, nil
}

type notifications struct {
	calls  int
	reason string
	fail   bool
}

func fixture() (*Service, *accountRepository, *authAdmin, *notifications) {
	repo := &accountRepository{account: domain.Account{ID: uuid.New(), Role: "candidate", Email: "user@example.com", Name: "Alex"}}
	mail := &notifications{}
	auth := &authAdmin{repo: repo, mail: mail}
	return New(repo, auth), repo, auth, mail
}

func TestTransitionAndNoOpNotifications(t *testing.T) {
	svc, repo, auth, mail := fixture()
	seconds := int64(3600)
	request := domain.LockRequest{Reason: "  Repeated spam  ", ExpiresIn: &seconds}
	result, err := svc.SetLock(context.Background(), uuid.Nil, "admin-cookie", repo.account.ID, true, request)
	if err != nil || !result.Changed || result.Notification.Status != "accepted" || auth.input.Reason != "Repeated spam" || mail.reason != "Repeated spam" || repo.account.LockExpiresAt == nil {
		t.Fatalf("lock: result=%+v err=%v", result, err)
	}
	result, err = svc.SetLock(context.Background(), uuid.Nil, "admin-cookie", repo.account.ID, true, request)
	if err != nil || result.Changed || auth.calls != 1 || mail.calls != 1 {
		t.Fatalf("repeated lock should be a no-op: %+v %v", result, err)
	}
	result, err = svc.SetLock(context.Background(), uuid.Nil, "admin-cookie", repo.account.ID, false, domain.LockRequest{})
	if err != nil || !result.Changed || result.User.IsLocked || auth.calls != 2 || mail.calls != 2 {
		t.Fatalf("unlock: %+v %v", result, err)
	}
	_, err = svc.SetLock(context.Background(), uuid.Nil, "admin-cookie", repo.account.ID, false, domain.LockRequest{})
	if err != nil || auth.calls != 2 || mail.calls != 2 {
		t.Fatalf("repeated unlock must not send mail")
	}
}

func TestExpiredLockCanBeRelocked(t *testing.T) {
	svc, repo, auth, mail := fixture()
	expired := time.Now().Add(-time.Hour)
	repo.account.IsLocked, repo.account.LockExpiresAt = true, &expired
	result, err := svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, true, domain.LockRequest{Reason: "New public reason"})
	if err != nil || !result.Changed || result.User.LockExpiresAt != nil || auth.calls != 1 || mail.calls != 1 {
		t.Fatalf("expired relock: %+v %v", result, err)
	}
	// Clearing an already expired raw flag does not notify an effective access transition.
	repo.account.LockExpiresAt = &expired
	result, err = svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, false, domain.LockRequest{})
	if err != nil || !result.Changed || result.Notification.Status != "not-needed" || mail.calls != 1 {
		t.Fatalf("expired cleanup: %+v %v", result, err)
	}
}

func TestPolicyAndMailFailure(t *testing.T) {
	svc, repo, auth, mail := fixture()
	repo.account.Role = "admin"
	_, err := svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, true, domain.LockRequest{Reason: "Reason"})
	if !apperror.IsCode(err, apperror.CodeForbidden) || auth.calls != 0 {
		t.Fatalf("admin target must be protected: %v", err)
	}
	repo.account.Role = "candidate"
	for _, request := range []domain.LockRequest{{Reason: " "}, {Reason: "Reason", ExpiresIn: new(int64)}} {
		_, err := svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, true, request)
		if !apperror.IsCode(err, apperror.CodeValidation) || auth.calls != 0 {
			t.Fatalf("invalid request: %v", err)
		}
	}
	mail.fail = true
	result, err := svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, true, domain.LockRequest{Reason: "Public reason"})
	if err != nil || !result.User.IsLocked || !result.Changed || result.Notification.Status != "failed" {
		t.Fatalf("mail failure must preserve lock: %+v %v", result, err)
	}
}

func TestNFR6_AccountLockNoticeFailure(t *testing.T) {
	t.Run("lock_remains_effective", TestPolicyAndMailFailure)
	t.Run("auth_response_keeps_failed_status", TestBetterAuthPluginInvocation)
	t.Logf("N-6: 1 account-lock email fault checked for an effective lock and notification.status=failed")
}

func TestAdjustWalletValidationAndSuccess(t *testing.T) {
	svc, repo, _, _ := fixture()
	adminID := uuid.New()
	repo.account.Role = "recruiter"
	repo.account.CoinBalance = 500

	// Self-adjustment is forbidden
	if _, err := svc.AdjustWallet(context.Background(), repo.account.ID, repo.account.ID, domain.WalletAdjustRequest{
		Delta:          100,
		Reason:         "Self grant attempt",
		IdempotencyKey: "11111111-1111-1111-1111-111111111111",
	}); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Fatalf("self adjust must be forbidden: %v", err)
	}

	// Zero delta, short reason, missing idempotency key fail validation
	invalidCases := []domain.WalletAdjustRequest{
		{Delta: 0, Reason: "Valid reason here", IdempotencyKey: "key-1"},
		{Delta: 100, Reason: "ab", IdempotencyKey: "key-2"},
		{Delta: 100, Reason: "Valid reason here", IdempotencyKey: "   "},
		{Delta: 2_000_000, Reason: "Exceeds max single adjustment", IdempotencyKey: "key-3"},
	}
	for _, req := range invalidCases {
		if _, err := svc.AdjustWallet(context.Background(), adminID, repo.account.ID, req); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Fatalf("expected validation error for %+v, got %v", req, err)
		}
	}

	// Valid credit
	res, err := svc.AdjustWallet(context.Background(), adminID, repo.account.ID, domain.WalletAdjustRequest{
		Delta:          250,
		Reason:         "  Enterprise onboarding grant  ",
		IdempotencyKey: "22222222-2222-2222-2222-222222222222",
	})
	if err != nil || res.User.CoinBalance != 750 || res.Delta != 250 {
		t.Fatalf("valid credit failed: res=%+v err=%v", res, err)
	}

	// Valid debit
	res, err = svc.AdjustWallet(context.Background(), adminID, repo.account.ID, domain.WalletAdjustRequest{
		Delta:          -150,
		Reason:         "Manual correction",
		IdempotencyKey: "33333333-3333-3333-3333-333333333333",
	})
	if err != nil || res.User.CoinBalance != 600 || res.Delta != -150 {
		t.Fatalf("valid debit failed: res=%+v err=%v", res, err)
	}
}

func TestUpdateConfigValidationAndSuccess(t *testing.T) {
	svc, repo, _, _ := fixture()
	adminID := uuid.New()
	repo.account.Role = "recruiter"

	tooLow := int32(0)
	if _, err := svc.UpdateConfig(context.Background(), adminID, repo.account.ID, domain.UserConfigRequest{
		QuestionBankLimit: &tooLow,
	}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("expected validation error for limit 0, got %v", err)
	}

	tooHigh := int32(50001)
	if _, err := svc.UpdateConfig(context.Background(), adminID, repo.account.ID, domain.UserConfigRequest{
		QuestionBankLimit: &tooHigh,
	}); !apperror.IsCode(err, apperror.CodeValidation) {
		t.Fatalf("expected validation error for limit 50001, got %v", err)
	}

	custom := int32(100)
	acc, err := svc.UpdateConfig(context.Background(), adminID, repo.account.ID, domain.UserConfigRequest{
		QuestionBankLimit: &custom,
		Reason:            "Starter tier quota",
	})
	if err != nil || acc.QuestionBankLimit != 100 || acc.QuestionBankCustomLimit == nil || *acc.QuestionBankCustomLimit != 100 {
		t.Fatalf("custom limit update failed: acc=%+v err=%v", acc, err)
	}

	// Reset to system default (nil)
	acc, err = svc.UpdateConfig(context.Background(), adminID, repo.account.ID, domain.UserConfigRequest{
		QuestionBankLimit: nil,
		Reason:            "Reset to system default",
	})
	if err != nil || acc.QuestionBankLimit != 100 || acc.QuestionBankCustomLimit != nil {
		t.Fatalf("reset to default failed: acc=%+v err=%v", acc, err)
	}
}
