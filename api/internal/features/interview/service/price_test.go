package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// pricedRepository adds a per-Candidate price to the fake, as the interview repository does with user_configs.
type pricedRepository struct {
	*fakeRepository
	override     *int32
	err          error
	gotCandidate uuid.UUID
	gotFallback  int32
}

func (r *pricedRepository) PracticePrice(_ context.Context, candidateID uuid.UUID, fallback int32) (int32, error) {
	r.gotCandidate, r.gotFallback = candidateID, fallback
	if r.err != nil {
		return 0, r.err
	}
	if r.override != nil {
		return *r.override, nil
	}
	return fallback, nil
}

func pricedService(t *testing.T, repo Repository, live int32) *Service {
	t.Helper()
	svc, err := New(repo, Settings{})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	svc.SetSettingsSource(&switchable{values: bizsettings.Values{PracticePriceCoins: live}})
	return svc
}

func TestPracticePriceIsTheCandidatesOwnPrice(t *testing.T) {
	free := int32(0)
	repo := &pricedRepository{fakeRepository: &fakeRepository{}, override: &free}
	candidate := uuid.New()
	price, err := pricedService(t, repo, 9).PracticePrice(context.Background(), candidate, candidateRole)
	if err != nil {
		t.Fatal(err)
	}
	if price.PracticeCoins != 0 {
		t.Fatalf("practice_coins = %d, want the Admin's override 0", price.PracticeCoins)
	}
	if repo.gotCandidate != candidate || repo.gotFallback != 9 {
		t.Fatalf("repository asked for %s with fallback %d, want %s and the live price 9", repo.gotCandidate, repo.gotFallback, candidate)
	}
}

func TestPracticePriceWithoutOverrideIsTheLivePrice(t *testing.T) {
	repo := &pricedRepository{fakeRepository: &fakeRepository{}}
	price, err := pricedService(t, repo, 9).PracticePrice(context.Background(), uuid.New(), candidateRole)
	if err != nil {
		t.Fatal(err)
	}
	if price.PracticeCoins != 9 {
		t.Fatalf("practice_coins = %d, want the live price 9", price.PracticeCoins)
	}
}

func TestPracticePriceFallsBackWhenTheRepositoryHasNoOverrides(t *testing.T) {
	price, err := pricedService(t, &fakeRepository{}, 7).PracticePrice(context.Background(), uuid.New(), candidateRole)
	if err != nil {
		t.Fatal(err)
	}
	if price.PracticeCoins != 7 {
		t.Fatalf("practice_coins = %d, want 7", price.PracticeCoins)
	}
}

func TestPracticePriceIsForCandidatesOnly(t *testing.T) {
	repo := &pricedRepository{fakeRepository: &fakeRepository{}}
	_, err := pricedService(t, repo, 9).PracticePrice(context.Background(), uuid.New(), "recruiter")
	assertCode(t, err, apperror.CodeForbidden)
	if repo.gotCandidate != uuid.Nil {
		t.Fatal("a recruiter's request reached the repository")
	}
}

func TestPracticePriceReportsARepositoryFailure(t *testing.T) {
	failure := errors.New("database is down")
	repo := &pricedRepository{fakeRepository: &fakeRepository{}, err: failure}
	if _, err := pricedService(t, repo, 9).PracticePrice(context.Background(), uuid.New(), candidateRole); !errors.Is(err, failure) {
		t.Fatalf("error = %v, want the repository failure", err)
	}
}
