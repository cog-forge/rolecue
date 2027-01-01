package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/account/domain"
	"github.com/cog-forge/rolecue/api/internal/features/account/repository"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

type fakeRepo struct {
	work      domain.ErasureBlockers
	keys      []string
	eraseErr  error
	models    []string
	applied   []uuid.UUID
	inUse     map[string]bool
	inUseErr  error
	erased    bool
	calls     []string
	profile   domain.ExportProfile
	postings  []domain.ExportPosting
	apps      []domain.ExportApplication
	interview []domain.ExportInterview
	setups    []domain.ExportInterviewSetup
	wallet    domain.ExportWallet
	avatars   []domain.ExportAvatar
	listings  []domain.ExportListing

	hasPassword, pending bool
	balance              int32
}

func (f *fakeRepo) HasPassword(context.Context, uuid.UUID) (bool, error) { return f.hasPassword, nil }
func (f *fakeRepo) PendingPayment(context.Context, uuid.UUID) (bool, error) {
	return f.pending, nil
}
func (f *fakeRepo) WalletBalance(context.Context, uuid.UUID) (int32, error) { return f.balance, nil }

func (f *fakeRepo) Account(context.Context, uuid.UUID) (domain.Identity, error) {
	return domain.Identity{}, nil
}
func (f *fakeRepo) ActiveWork(context.Context, uuid.UUID) (domain.ErasureBlockers, error) {
	f.calls = append(f.calls, "work")
	return f.work, nil
}
func (f *fakeRepo) StorageKeys(context.Context, uuid.UUID) ([]string, error) {
	f.calls = append(f.calls, "keys")
	return f.keys, nil
}
func (f *fakeRepo) Erase(context.Context, uuid.UUID, bool) ([]string, error) {
	f.calls = append(f.calls, "erase")
	if f.eraseErr == nil {
		f.erased = true
	}
	return f.models, f.eraseErr
}
func (f *fakeRepo) IntakeClosedPostings(context.Context, uuid.UUID) ([]uuid.UUID, error) {
	f.calls = append(f.calls, "postings")
	return f.applied, nil
}
func (f *fakeRepo) ModelKeyInUse(_ context.Context, key string) (bool, error) {
	f.calls = append(f.calls, "inuse")
	if f.inUseErr != nil {
		return false, f.inUseErr
	}
	return f.inUse[key], nil
}
func (f *fakeRepo) ExportProfile(context.Context, uuid.UUID) (domain.ExportProfile, error) {
	return f.profile, nil
}
func (f *fakeRepo) ExportRoleProfiles(context.Context, uuid.UUID) ([]domain.ExportRoleProfile, error) {
	return nil, nil
}
func (f *fakeRepo) ExportApplications(context.Context, uuid.UUID) ([]domain.ExportApplication, error) {
	return f.apps, nil
}
func (f *fakeRepo) ExportInterviewSetups(context.Context, uuid.UUID) ([]domain.ExportInterviewSetup, error) {
	return f.setups, nil
}
func (f *fakeRepo) ExportInterviews(context.Context, uuid.UUID) ([]domain.ExportInterview, error) {
	return f.interview, nil
}
func (f *fakeRepo) ExportPostings(context.Context, uuid.UUID) ([]domain.ExportPosting, error) {
	return f.postings, nil
}
func (f *fakeRepo) ExportWallet(context.Context, uuid.UUID) (domain.ExportWallet, error) {
	return f.wallet, nil
}
func (f *fakeRepo) ExportAvatars(context.Context, uuid.UUID) ([]domain.ExportAvatar, error) {
	return f.avatars, nil
}
func (f *fakeRepo) ExportListings(context.Context, uuid.UUID) ([]domain.ExportListing, error) {
	return f.listings, nil
}
func (f *fakeRepo) ExportRecruiterQuestionBank(context.Context, uuid.UUID) ([]domain.ExportRecruiterQuestion, error) {
	return nil, nil
}
func (f *fakeRepo) ExportCandidateQuestionBank(context.Context, uuid.UUID) ([]domain.ExportCandidateQuestion, error) {
	return nil, nil
}

type fakeStore struct {
	deleted   []string
	failOn    string
	missing   map[string]bool
	signedTTL []time.Duration
	signedKey []string
}

func (s *fakeStore) Delete(_ context.Context, key string) error {
	if key == s.failOn {
		return errors.New("storage down")
	}
	if s.missing[key] {
		return fmt.Errorf("delete: %w", storage.ErrNotFound)
	}
	s.deleted = append(s.deleted, key)
	return nil
}

func (s *fakeStore) PresignGetWithOverrides(_ context.Context, key string, ttl time.Duration, _ storage.GetOverrides) (storage.SignedRequest, error) {
	s.signedKey = append(s.signedKey, key)
	s.signedTTL = append(s.signedTTL, ttl)
	return storage.SignedRequest{URL: "https://store.test/" + key, ExpiresAt: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).Add(ttl)}, nil
}

// fakeProof is a sign-in from startedAt whose password is "right".
type fakeProof struct{ startedAt time.Time }

func (fakeProof) VerifyPassword(_ context.Context, _ *http.Request, password string) error {
	if password != "right" {
		return apperror.New(apperror.CodeReauthFailed, "wrong")
	}
	return nil
}
func (fakeProof) VerifyTOTP(context.Context, *http.Request, string) error { return nil }
func (f fakeProof) SessionStartedAt(context.Context, *http.Request) (time.Time, error) {
	return f.startedAt, nil
}

func newService(r *fakeRepo, s *fakeStore) *Service {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	return &Service{repository: r, store: s, proof: fakeProof{startedAt: now}, now: func() time.Time { return now }}
}

func confirm(word string) domain.ErasureRequest { return domain.ErasureRequest{Confirm: word} }

func TestEraseAsksForProofAndProtectsMoney(t *testing.T) {
	ctx, u := context.Background(), user("candidate")
	repo := &fakeRepo{hasPassword: true, balance: 3}
	svc := newService(repo, &fakeStore{})
	in := confirm("DELETE")
	code(t, svc.Erase(ctx, u, in, nil), apperror.CodeReauthRequired)
	in.Password = "wrong"
	code(t, svc.Erase(ctx, u, in, nil), apperror.CodeReauthFailed)
	in.Password = "right"
	code(t, svc.Erase(ctx, u, in, nil), apperror.CodeWalletForfeitUnconfirmed)
	in.ForfeitBalance, repo.pending = true, true
	code(t, svc.Erase(ctx, u, in, nil), apperror.CodeAccountHasPendingPayment)
	repo.pending = false
	if repo.erased {
		t.Fatal("erased before every check passed")
	}
	if err := svc.Erase(ctx, u, in, nil); err != nil || !repo.erased {
		t.Fatalf("err = %v, erased = %v", err, repo.erased)
	}

	old := newService(&fakeRepo{}, &fakeStore{})
	old.proof = fakeProof{startedAt: old.now().Add(-domain.RecentSignInWindow - time.Second)}
	code(t, old.Erase(ctx, u, confirm("DELETE"), nil), apperror.CodeReauthRequired)
}

func user(role string) authdomain.User {
	return authdomain.User{ID: uuid.New(), Email: "Person@Example.test", Role: role}
}

func code(t *testing.T, err error, want apperror.Code) {
	t.Helper()
	if !apperror.IsCode(err, want) {
		t.Fatalf("error = %v, want code %s", err, want)
	}
}

func TestEraseRefusals(t *testing.T) {
	repo, store := &fakeRepo{keys: []string{"k1"}}, &fakeStore{}
	svc := newService(repo, store)
	code(t, svc.Erase(context.Background(), user("admin"), confirm("DELETE"), nil), apperror.CodeAdminCannotSelfDelete)
	code(t, svc.Erase(context.Background(), user("candidate"), confirm("delete me"), nil), apperror.CodeValidation)
	code(t, svc.Erase(context.Background(), user("candidate"), confirm(""), nil), apperror.CodeValidation)
	if len(repo.calls) != 0 || len(store.deleted) != 0 {
		t.Fatalf("refusals touched data: %v %v", repo.calls, store.deleted)
	}
}

func TestEraseRefusesActiveRecruiterWithCountsOnly(t *testing.T) {
	repo := &fakeRepo{work: domain.ErasureBlockers{OpenPostings: 2, ApplicationsInProgress: 5}, keys: []string{"k1"}}
	store := &fakeStore{}
	err := newService(repo, store).Erase(context.Background(), user("recruiter"), confirm("DELETE"), nil)
	code(t, err, apperror.CodeAccountHasActiveWork)
	var appErr *apperror.AppError
	if !errors.As(err, &appErr) || appErr.Message != "close your work before deleting the account: 2 open job postings, 5 applications on your postings" {
		t.Fatalf("message = %v", err)
	}
	if len(store.deleted) != 0 || repo.erased {
		t.Fatal("an active recruiter lost data")
	}
}

func TestEraseDeletesObjectsBeforeRows(t *testing.T) {
	repo := &fakeRepo{keys: []string{"cv", "https://example.test/jd", "rec"}}
	store := &fakeStore{missing: map[string]bool{"rec": true}}
	u := user("candidate")
	if err := newService(repo, store).Erase(context.Background(), u, confirm(" person@example.TEST "), nil); err != nil {
		t.Fatal(err)
	}
	if len(store.deleted) != 1 || store.deleted[0] != "cv" {
		t.Fatalf("deleted = %v (a web URL is skipped, a missing object counts as deleted)", store.deleted)
	}
	if !repo.erased || repo.calls[len(repo.calls)-1] != "erase" {
		t.Fatalf("rows must be deleted last: %v", repo.calls)
	}
}

func TestEraseStorageFailureKeepsTheAccountAndCanBeRetried(t *testing.T) {
	repo := &fakeRepo{keys: []string{"a", "b"}}
	store := &fakeStore{failOn: "b"}
	svc := newService(repo, store)
	u := user("candidate")
	code(t, svc.Erase(context.Background(), u, confirm("DELETE"), nil), apperror.CodeInternal)
	if repo.erased {
		t.Fatal("rows were deleted although storage failed")
	}
	store.failOn = ""
	store.missing = map[string]bool{"a": true} // already removed by the first attempt
	if err := svc.Erase(context.Background(), u, confirm("DELETE"), nil); err != nil {
		t.Fatalf("retry: %v", err)
	}
	if !repo.erased {
		t.Fatal("retry did not erase")
	}
}

func TestEraseRaceWithNewActiveWork(t *testing.T) {
	repo := &fakeRepo{eraseErr: repository.ErrActiveWork}
	err := newService(repo, &fakeStore{}).Erase(context.Background(), user("recruiter"), confirm("DELETE"), nil)
	// The recheck reports the counts again; here the fake reports none, so the refusal carries zeros.
	code(t, err, apperror.CodeAccountHasActiveWork)
}

func TestExportRecruiterScopeIsProfileAndPostings(t *testing.T) {
	repo := &fakeRepo{postings: []domain.ExportPosting{{ID: uuid.New(), Title: "Go dev"}}, apps: []domain.ExportApplication{{ID: uuid.New()}}}
	out, err := newService(repo, &fakeStore{}).Export(context.Background(), user("recruiter"))
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Postings) != 1 || len(out.Applications) != 0 || len(out.Interviews) != 0 {
		t.Fatalf("recruiter export = %+v", out)
	}
}

// Deleting the account loses the coins and the avatars, so the copy offered before it holds them for both roles.
func TestExportHoldsTheWalletAndAvatarsForBothRoles(t *testing.T) {
	repo := &fakeRepo{
		wallet:   domain.ExportWallet{BalanceCoins: 7, Transactions: []domain.ExportTransaction{{ID: uuid.New(), Direction: "in", Coins: 7}}},
		avatars:  []domain.ExportAvatar{{ID: uuid.New(), Name: "Mine"}},
		listings: []domain.ExportListing{{ID: uuid.New(), Title: "For sale"}},
	}
	for _, role := range []string{"candidate", "recruiter"} {
		out, err := newService(repo, &fakeStore{}).Export(context.Background(), user(role))
		if err != nil {
			t.Fatal(err)
		}
		if out.Wallet.BalanceCoins != 7 || len(out.Wallet.Transactions) != 1 || len(out.Avatars) != 1 || len(out.MarketplaceListings) != 1 {
			t.Fatalf("%s export = %+v", role, out)
		}
	}
}

func TestExportCandidateLinksUseFifteenMinuteTTL(t *testing.T) {
	cv, rec := "cv-key", "rec-key"
	web := "https://example.test/cv.pdf"
	repo := &fakeRepo{
		apps:      []domain.ExportApplication{{ID: uuid.New(), CVKey: &cv}, {ID: uuid.New(), CVKey: &web}, {ID: uuid.New()}},
		interview: []domain.ExportInterview{{ID: uuid.New(), Type: "practice", RecordKey: &rec}, {ID: uuid.New(), Type: "practice"}},
	}
	store := &fakeStore{}
	out, err := newService(repo, store).Export(context.Background(), user("candidate"))
	if err != nil {
		t.Fatal(err)
	}
	if domain.ExportLinkTTL != 15*time.Minute || out.LinkTTLSeconds != 900 {
		t.Fatalf("ttl = %v / %d", domain.ExportLinkTTL, out.LinkTTLSeconds)
	}
	if len(store.signedKey) != 2 {
		t.Fatalf("signed %v, want the CV and the recording only", store.signedKey)
	}
	for _, ttl := range store.signedTTL {
		if ttl != 15*time.Minute {
			t.Fatalf("signed with ttl %v", ttl)
		}
	}
	if out.Applications[0].CV == nil || out.Applications[1].CV != nil || out.Applications[2].CV != nil {
		t.Fatalf("cv links = %+v", out.Applications)
	}
	if !out.Applications[0].CV.ExpiresAt.Equal(out.GeneratedAt.Add(15 * time.Minute)) {
		t.Fatalf("expires_at = %v", out.Applications[0].CV.ExpiresAt)
	}
	if out.Interviews[0].Recording == nil || out.Interviews[1].Recording != nil {
		t.Fatalf("recording links = %+v", out.Interviews)
	}
}

func TestExportRefusesAdminAndAnonymous(t *testing.T) {
	svc := newService(&fakeRepo{}, &fakeStore{})
	_, err := svc.Export(context.Background(), user("admin"))
	code(t, err, apperror.CodeForbidden)
	_, err = svc.Export(context.Background(), authdomain.User{Role: "candidate"})
	code(t, err, apperror.CodeInvalidToken)
}

// Avatar models are removed only after the erasure committed, and only the ones nobody references any more.
func TestEraseRemovesOrphanModelsAfterCommitAndKeepsReferencedOnes(t *testing.T) {
	repo := &fakeRepo{keys: []string{"cv"}, models: []string{"gone", "gone", "taken", "missing"}, inUse: map[string]bool{"taken": true}}
	store := &fakeStore{missing: map[string]bool{"missing": true}}
	if err := newService(repo, store).Erase(context.Background(), user("candidate"), confirm("DELETE"), nil); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(store.deleted) != "[cv gone]" {
		t.Fatalf("deleted = %v, want the cv and the unreferenced model once", store.deleted)
	}
	if fmt.Sprint(repo.calls) != "[work keys postings erase inuse inuse inuse]" {
		t.Fatalf("calls = %v, want the model checks after the erase commit", repo.calls)
	}
}

// A failing object delete or recheck after the commit never fails the erasure: the account is gone, an orphan
// object stays and the other models are still processed.
func TestEraseModelCleanupFailureLeavesAnOrphanObject(t *testing.T) {
	repo := &fakeRepo{models: []string{"bad", "good"}}
	store := &fakeStore{failOn: "bad"}
	if err := newService(repo, store).Erase(context.Background(), user("candidate"), confirm("DELETE"), nil); err != nil {
		t.Fatalf("erasure failed after commit: %v", err)
	}
	if fmt.Sprint(store.deleted) != "[good]" || !repo.erased {
		t.Fatalf("deleted = %v erased = %v", store.deleted, repo.erased)
	}
	repo = &fakeRepo{models: []string{"a"}, inUseErr: errors.New("db down")}
	store = &fakeStore{}
	if err := newService(repo, store).Erase(context.Background(), user("candidate"), confirm("DELETE"), nil); err != nil || len(store.deleted) != 0 {
		t.Fatalf("err = %v deleted = %v: an unverified object must be kept", err, store.deleted)
	}
}

type fakeSettler struct {
	got   []uuid.UUID
	calls int
	err   error
}

func (f *fakeSettler) SettlePostings(_ context.Context, ids []uuid.UUID) error {
	f.calls++
	f.got = ids
	return f.err
}

// Erasing a Candidate can remove the last live Application of a posting whose intake was closed. That posting
// must then be settled (closed and refunded), and only after the rows are gone.
func TestEraseSettlesThePostingsTheCandidateAppliedTo(t *testing.T) {
	posting := uuid.New()
	repo := &fakeRepo{applied: []uuid.UUID{posting}}
	settler := &fakeSettler{err: errors.New("settle failed")}
	svc := newService(repo, &fakeStore{})
	svc.settler = settler
	if err := svc.Erase(context.Background(), user("candidate"), confirm("DELETE"), nil); err != nil {
		t.Fatalf("a settle failure after the commit must not fail the erasure: %v", err)
	}
	if settler.calls != 1 || len(settler.got) != 1 || settler.got[0] != posting || !repo.erased {
		t.Fatalf("settler = %+v, erased = %v, want the posting settled after the erase", settler, repo.erased)
	}

	failed := &fakeRepo{applied: []uuid.UUID{posting}, eraseErr: errors.New("db down")}
	again := &fakeSettler{}
	svc = newService(failed, &fakeStore{})
	svc.settler = again
	if err := svc.Erase(context.Background(), user("candidate"), confirm("DELETE"), nil); err == nil || again.calls != 0 {
		t.Fatalf("err = %v, settler calls = %d, want nothing settled when the erasure failed", err, again.calls)
	}
}
