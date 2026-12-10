package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func defaults() bizsettings.Values {
	return bizsettings.Values{
		PracticePriceCoins: 5, InventorySlotPriceCoins: 1, InterviewSlotPriceCoins: 1,
		MarketplaceMinPriceCoins: 1, MarketplaceMaxPriceCoins: 1_000_000,
		CoreQuestions: 8, FollowUpsPerQuestion: 1, QuestionBankSize: 50, MinQuestionsPerTopic: 5,
		AbandonedSessionMinutes: 15, StaleRecordingGraceMinutes: 5,
		ReusableQuestionBankLimit: 100, MaxActiveJobPostings: 20, DailyAIActionsLimit: 100,
	}
}

type fakeRepo struct {
	stored domain.Stored
	found  bool
	reads  int
	saves  int
}

func (f *fakeRepo) Current(context.Context) (domain.Stored, bool, error) {
	f.reads++
	return f.stored, f.found, nil
}

func (f *fakeRepo) Save(_ context.Context, adminID uuid.UUID, expected int32, values bizsettings.Values) (domain.Stored, error) {
	f.saves++
	if expected != f.stored.Version {
		return domain.Stored{}, apperror.New(apperror.CodeBusinessSettingsVersionConflict, "stale")
	}
	f.stored = domain.Stored{Version: expected + 1, Values: values, UpdatedBy: adminID, UpdatedByName: "Ada", UpdatedAt: time.Unix(1, 0)}
	f.found = true
	return f.stored, nil
}

type fakeApplier struct{ got *bizsettings.Values }

func (a *fakeApplier) Set(v bizsettings.Values) { a.got = &v }

func code(t *testing.T, err error) apperror.Code {
	t.Helper()
	var app *apperror.AppError
	if !asAppError(err, &app) {
		t.Fatalf("want an AppError, got %v", err)
	}
	return app.Code
}

func TestGetServesDefaultsAtVersionZero(t *testing.T) {
	svc, _ := New(&fakeRepo{}, defaults(), nil)
	got, err := svc.Get(context.Background(), "admin")
	if err != nil {
		t.Fatal(err)
	}
	if got.Version != 0 || got.Values != defaults() || got.UpdatedAt != nil || len(got.Bounds) != len(bizsettings.Fields()) {
		t.Fatalf("unexpected settings: %+v", got)
	}
}

func TestOnlyAdminsMayReadOrSave(t *testing.T) {
	repo := &fakeRepo{}
	svc, _ := New(repo, defaults(), nil)
	for _, role := range []string{"candidate", "recruiter", ""} {
		if _, err := svc.Get(context.Background(), role); code(t, err) != apperror.CodeForbidden {
			t.Errorf("Get as %q must be forbidden", role)
		}
		if _, err := svc.Save(context.Background(), uuid.New(), role, 0, defaults()); code(t, err) != apperror.CodeForbidden {
			t.Errorf("Save as %q must be forbidden", role)
		}
	}
	if repo.reads != 0 || repo.saves != 0 {
		t.Fatalf("the repository must not be touched before the role check (reads=%d saves=%d)", repo.reads, repo.saves)
	}
}

func TestSaveRejectsInvalidValuesWithoutWriting(t *testing.T) {
	repo := &fakeRepo{}
	svc, _ := New(repo, defaults(), nil)
	bad := defaults()
	bad.CoreQuestions = 99
	if _, err := svc.Save(context.Background(), uuid.New(), "admin", 0, bad); code(t, err) != apperror.CodeValidation {
		t.Fatal("out of bounds must be a validation error")
	}
	if _, err := svc.Save(context.Background(), uuid.New(), "admin", -1, defaults()); code(t, err) != apperror.CodeValidation {
		t.Fatal("negative expected_version must be a validation error")
	}
	if repo.saves != 0 {
		t.Fatal("nothing may be written")
	}
}

func TestSaveAppendsVersionAndRefreshesTheLiveSource(t *testing.T) {
	repo := &fakeRepo{}
	applier := &fakeApplier{}
	svc, _ := New(repo, defaults(), applier)
	v := defaults()
	v.PracticePriceCoins = 7
	got, err := svc.Save(context.Background(), uuid.New(), "admin", 0, v)
	if err != nil {
		t.Fatal(err)
	}
	if got.Version != 1 || got.Values.PracticePriceCoins != 7 || got.UpdatedByName != "Ada" || got.UpdatedAt == nil {
		t.Fatalf("unexpected saved settings: %+v", got)
	}
	if applier.got == nil || applier.got.PracticePriceCoins != 7 {
		t.Fatal("the live source must receive the saved values at once")
	}
	if got.Defaults.PracticePriceCoins != 5 {
		t.Fatal("the defaults must stay the startup defaults")
	}
}

func TestSaveWithStaleVersionConflicts(t *testing.T) {
	repo := &fakeRepo{stored: domain.Stored{Version: 3, Values: defaults()}, found: true}
	applier := &fakeApplier{}
	svc, _ := New(repo, defaults(), applier)
	if _, err := svc.Save(context.Background(), uuid.New(), "admin", 2, defaults()); code(t, err) != apperror.CodeBusinessSettingsVersionConflict {
		t.Fatal("a stale version must conflict")
	}
	if applier.got != nil {
		t.Fatal("a refused save must not touch the live source")
	}
}

func TestChangedFieldsNamesOldAndNew(t *testing.T) {
	a, b := defaults(), defaults()
	b.PracticePriceCoins = 9
	b.CoreQuestions = 4
	got := changedFields(a, b)
	if len(got) != 2 || got[0] != "practice_price_coins: 5 -> 9" || got[1] != "core_questions: 8 -> 4" {
		t.Fatalf("changed = %v", got)
	}
}

func asAppError(err error, target **apperror.AppError) bool {
	return errors.As(err, target)
}
