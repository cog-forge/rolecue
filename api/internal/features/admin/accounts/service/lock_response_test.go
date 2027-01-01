package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/admin/accounts/domain"
	"github.com/google/uuid"
)

// partialAuth answers like Better Auth: identity and lock fields only, every limit and price left at zero.
type partialAuth struct{}

func (partialAuth) SetLock(_ context.Context, _ string, id uuid.UUID, locking, _ bool, input domain.LockRequest) (domain.Transition, error) {
	user := domain.Account{ID: id, Name: "Alex", Email: "user@example.com", Role: "candidate", IsLocked: locking}
	if locking {
		user.LockReason = &input.Reason
	}
	return domain.Transition{User: user, Notification: domain.Notification{Status: "not-needed"}}, nil
}

// The Admin UI rejects a transition whose limits are zero, so a successful lock must still carry them.
func TestSetLockKeepsLimitsBetterAuthDoesNotReturn(t *testing.T) {
	repo := &accountRepository{account: domain.Account{
		ID: uuid.New(), Role: "candidate", Email: "user@example.com", Name: "Alex",
		CoinBalance: 7, QuestionBankLimit: 100, InterviewSlotPriceCoins: 1, PracticePriceCoins: 1,
		MaxActiveJobPostingsLimit: 5, DailyAIActionsLimit: 50,
	}}
	svc := New(repo, partialAuth{})
	for _, locking := range []bool{true, false} {
		result, err := svc.SetLock(context.Background(), uuid.Nil, "cookie", repo.account.ID, locking, domain.LockRequest{Reason: "policy breach"})
		if err != nil {
			t.Fatalf("locking=%v: %v", locking, err)
		}
		got := result.User
		if got.IsLocked != locking || got.CoinBalance != 7 || got.QuestionBankLimit != 100 || got.InterviewSlotPriceCoins != 1 ||
			got.PracticePriceCoins != 1 || got.MaxActiveJobPostingsLimit != 5 || got.DailyAIActionsLimit != 50 {
			t.Fatalf("locking=%v: response lost loaded fields: %+v", locking, got)
		}
	}
}

type fakeEntitlements struct{ limit int64 }

func (fakeEntitlements) Invalidate(uuid.UUID) {}
func (f fakeEntitlements) Int(context.Context, uuid.UUID, string) (int64, string, error) {
	return f.limit, "override", nil
}

// The detail shows the limit the question bank enforces (overrides, plan, purchased capacity), not just the
// user_configs value the query reads.
func TestGetShowsTheEffectiveQuestionBankLimit(t *testing.T) {
	repo := &accountRepository{account: domain.Account{ID: uuid.New(), Role: "recruiter", QuestionBankLimit: 100}}
	svc := New(repo, partialAuth{})
	if got, err := svc.Get(context.Background(), repo.account.ID); err != nil || got.QuestionBankLimit != 100 {
		t.Fatalf("without entitlements: limit = %d, err = %v, want the stored 100", got.QuestionBankLimit, err)
	}
	svc.SetEntitlementInvalidator(fakeEntitlements{limit: 350})
	if got, err := svc.Get(context.Background(), repo.account.ID); err != nil || got.QuestionBankLimit != 350 {
		t.Fatalf("with entitlements: limit = %d, err = %v, want the effective 350", got.QuestionBankLimit, err)
	}
}

// The reason is emailed to the locked person, so "." is refused before anything changes.
func TestSetLockRefusesAReasonThatSaysNothing(t *testing.T) {
	repo := &accountRepository{account: domain.Account{ID: uuid.New(), Role: "candidate", Email: "user@example.com", Name: "Alex"}}
	svc := New(repo, &authAdmin{repo: repo, mail: &notifications{}})
	for _, reason := range []string{".", "......", "12345"} {
		if _, err := svc.SetLock(context.Background(), uuid.New(), "cookie", repo.account.ID, true, domain.LockRequest{Reason: reason}); err == nil {
			t.Errorf("reason %q was accepted", reason)
		}
	}
	if len(repo.lockAudits) != 0 {
		t.Fatalf("audits = %v, want none", repo.lockAudits)
	}
}

// A lock or unlock the identity service confirmed is audited with the Admin who did it; a no-op is not.
func TestSetLockWritesTheAuditRowOnlyForARealChange(t *testing.T) {
	repo := &accountRepository{account: domain.Account{ID: uuid.New(), Role: "candidate", Email: "user@example.com", Name: "Alex"}}
	svc := New(repo, &authAdmin{repo: repo, mail: &notifications{}})
	admin := uuid.New()
	request := domain.LockRequest{Reason: "policy breach"}
	if _, err := svc.SetLock(context.Background(), admin, "cookie", repo.account.ID, true, request); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetLock(context.Background(), admin, "cookie", repo.account.ID, true, request); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetLock(context.Background(), admin, "cookie", repo.account.ID, false, domain.LockRequest{}); err != nil {
		t.Fatal(err)
	}
	if len(repo.lockAudits) != 2 || !repo.lockAudits[0] || repo.lockAudits[1] {
		t.Fatalf("audits = %v, want one lock and one unlock, none for the repeated lock", repo.lockAudits)
	}
}
