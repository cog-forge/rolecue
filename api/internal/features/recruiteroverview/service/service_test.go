package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/recruiteroverview/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

var fixedNow = time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)

type fakeRepository struct {
	calls     int
	recruiter uuid.UUID
	window    domain.RecruiterOverviewWindow
	previous  domain.RecruiterOverviewWindow
	top       []domain.RecruiterTopPosting
	failAt    string
}

func (f *fakeRepository) record(name string, id uuid.UUID, window, previous domain.RecruiterOverviewWindow) error {
	f.calls++
	f.recruiter, f.window, f.previous = id, window, previous
	if f.failAt == name {
		return errors.New(name + " failed")
	}
	return nil
}

func (f *fakeRepository) Applications(_ context.Context, id uuid.UUID, w, p domain.RecruiterOverviewWindow) (domain.RecruiterOverviewApplications, error) {
	return domain.RecruiterOverviewApplications{ReceivedInWindow: 4, ReceivedInPreviousWindow: 2}, f.record("applications", id, w, p)
}

func (f *fakeRepository) Interviews(_ context.Context, id uuid.UUID, w, p domain.RecruiterOverviewWindow) (domain.RecruiterOverviewInterviews, error) {
	return domain.RecruiterOverviewInterviews{CompletedInWindow: 3}, f.record("interviews", id, w, p)
}

func (f *fakeRepository) Postings(_ context.Context, id uuid.UUID) (domain.RecruiterOverviewPostings, error) {
	f.calls++
	if f.failAt == "postings" {
		return domain.RecruiterOverviewPostings{}, errors.New("postings failed")
	}
	return domain.RecruiterOverviewPostings{Total: 5, Open: 2}, nil
}

func (f *fakeRepository) Activity(_ context.Context, id uuid.UUID, w, p domain.RecruiterOverviewWindow) (domain.RecruiterOverviewActivity, error) {
	return domain.RecruiterOverviewActivity{BucketDays: 1}, f.record("activity", id, w, p)
}

func (f *fakeRepository) TopPostings(_ context.Context, id uuid.UUID, w, p domain.RecruiterOverviewWindow) ([]domain.RecruiterTopPosting, error) {
	return f.top, f.record("top", id, w, p)
}

func newTestService(t *testing.T, repo Repository) *Service {
	t.Helper()
	svc, err := New(repo)
	if err != nil {
		t.Fatal(err)
	}
	svc.now = func() time.Time { return fixedNow }
	return svc
}

func TestNewRequiresARepository(t *testing.T) {
	if _, err := New(nil); err == nil {
		t.Fatal("expected an error without a repository")
	}
}

func TestGetIsForRecruitersOnlyAndQueriesNothingOtherwise(t *testing.T) {
	for _, role := range []string{"candidate", "admin", ""} {
		repo := &fakeRepository{}
		_, err := newTestService(t, repo).Get(context.Background(), uuid.New(), role, 30)
		var appErr *apperror.AppError
		if !errors.As(err, &appErr) || appErr.Code != apperror.CodeForbidden {
			t.Fatalf("role %q: want FORBIDDEN, got %v", role, err)
		}
		if repo.calls != 0 {
			t.Fatalf("role %q: repository was read %d times", role, repo.calls)
		}
	}
}

func TestGetRejectsAWindowThatIsNotOffered(t *testing.T) {
	for _, days := range []int{-7, 1, 14, 365} {
		_, err := newTestService(t, &fakeRepository{}).Get(context.Background(), uuid.New(), "recruiter", days)
		var appErr *apperror.AppError
		if !errors.As(err, &appErr) || appErr.Code != apperror.CodeValidation {
			t.Fatalf("days %d: want a validation error, got %v", days, err)
		}
	}
}

func TestGetBuildsTwoAdjacentWindowsForTheCallerOnly(t *testing.T) {
	recruiter := uuid.New()
	for days, want := range map[int]int{0: 30, 7: 7, 30: 30, 90: 90} {
		repo := &fakeRepository{}
		out, err := newTestService(t, repo).Get(context.Background(), recruiter, "recruiter", days)
		if err != nil {
			t.Fatal(err)
		}
		span := time.Duration(want) * 24 * time.Hour
		if out.Window.Days != want || !out.Window.To.Equal(fixedNow) || !out.Window.From.Equal(fixedNow.Add(-span)) {
			t.Fatalf("days %d: window %+v", days, out.Window)
		}
		if !out.PreviousWindow.To.Equal(out.Window.From) || !out.PreviousWindow.From.Equal(out.Window.From.Add(-span)) {
			t.Fatalf("days %d: previous window %+v does not end where the window starts", days, out.PreviousWindow)
		}
		if repo.recruiter != recruiter {
			t.Fatalf("days %d: the repository was asked about %s", days, repo.recruiter)
		}
	}
}

func TestGetNeverReturnsANilTopList(t *testing.T) {
	out, err := newTestService(t, &fakeRepository{}).Get(context.Background(), uuid.New(), "recruiter", 30)
	if err != nil {
		t.Fatal(err)
	}
	if out.TopPostings == nil || len(out.TopPostings) != 0 {
		t.Fatalf("top postings = %#v, want an empty non-nil slice", out.TopPostings)
	}
	if out.Applications.ReceivedInWindow != 4 || out.Postings.Total != 5 {
		t.Fatalf("blocks were not carried through: %+v", out)
	}
}

func TestGetStopsAtTheFirstFailingBlock(t *testing.T) {
	for _, block := range []string{"applications", "interviews", "postings", "activity", "top"} {
		_, err := newTestService(t, &fakeRepository{failAt: block}).Get(context.Background(), uuid.New(), "recruiter", 30)
		if err == nil {
			t.Fatalf("%s failure was swallowed", block)
		}
	}
}

func TestGetRangeUsesTheChosenBoundsAndAnEqualPreviousRange(t *testing.T) {
	repo := &fakeRepository{}
	svc := newTestService(t, repo)
	from := fixedNow.Add(-10 * 24 * time.Hour)
	to := fixedNow.Add(-3 * 24 * time.Hour)
	out, err := svc.GetRange(context.Background(), uuid.New(), "recruiter", from, to)
	if err != nil {
		t.Fatal(err)
	}
	if !out.Window.From.Equal(from) || !out.Window.To.Equal(to) || out.Window.Days != 7 {
		t.Fatalf("window %+v", out.Window)
	}
	if !out.PreviousWindow.To.Equal(from) || !out.PreviousWindow.From.Equal(from.Add(-7*24*time.Hour)) {
		t.Fatalf("previous window %+v", out.PreviousWindow)
	}
}

func TestGetRangeClampsTheEndToNowAndRefusesBadRanges(t *testing.T) {
	svc := newTestService(t, &fakeRepository{})
	out, err := svc.GetRange(context.Background(), uuid.New(), "recruiter", fixedNow.Add(-48*time.Hour), fixedNow.Add(24*time.Hour))
	if err != nil || !out.Window.To.Equal(fixedNow) {
		t.Fatalf("future end not clamped: %+v %v", out.Window, err)
	}
	for name, span := range map[string][2]time.Duration{"empty": {-time.Minute, 0}, "too long": {-400 * 24 * time.Hour, 0}, "reversed": {0, -time.Hour}} {
		if _, err := svc.GetRange(context.Background(), uuid.New(), "recruiter", fixedNow.Add(span[0]), fixedNow.Add(span[1])); err == nil {
			t.Errorf("%s: want a validation error", name)
		}
	}
	if _, err := svc.GetRange(context.Background(), uuid.New(), "candidate", fixedNow.Add(-48*time.Hour), fixedNow); err == nil {
		t.Error("a candidate must be refused")
	}
}
