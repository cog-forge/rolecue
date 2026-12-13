package service

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
)

type fakePolicy struct {
	allowed map[string]map[string]bool // kind -> key
	err     error
	calls   int
	owner   uuid.UUID
}

func (f *fakePolicy) Allowed(_ context.Context, owner uuid.UUID, kind string) (func(string) bool, error) {
	f.calls++
	f.owner = owner
	if f.err != nil {
		return nil, f.err
	}
	return func(k string) bool { return f.allowed[kind][k] }, nil
}

func TestBuiltinAllowed(t *testing.T) {
	d := builtinAllowed(KindDifficulty)
	for _, k := range []string{"easy", "medium", "hard"} {
		if !d(k) {
			t.Errorf("difficulty %s rejected", k)
		}
	}
	for _, k := range []string{"", "expert", "Easy", "conceptual"} {
		if d(k) {
			t.Errorf("difficulty %q accepted", k)
		}
	}
	q := builtinAllowed(KindQuestionType)
	for _, k := range []string{"conceptual", "practical", "debugging", "problem_solving", "system_design", "behavioral"} {
		if !q(k) {
			t.Errorf("type %s rejected", k)
		}
	}
	if q("easy") || q("quiz") || q("") {
		t.Error("bogus type accepted")
	}
}

func TestValidateOptionKey(t *testing.T) {
	allowed := func(k string) bool { return k == "expert" || k == "easy" }
	if v, err := validateOptionKey(nil, allowed, "difficulty"); v != nil || err != nil {
		t.Errorf("nil: %v %v", v, err)
	}
	for _, blank := range []string{"", "   "} {
		if v, err := validateOptionKey(sp(blank), allowed, "difficulty"); v != nil || err != nil {
			t.Errorf("blank %q must clear: %v %v", blank, v, err)
		}
	}
	if v, err := validateOptionKey(sp("  EXPERT "), allowed, "difficulty"); err != nil || v == nil || *v != "expert" {
		t.Errorf("normalise: %v %v", v, err)
	}
	if _, err := validateOptionKey(sp("insane"), allowed, "difficulty"); err == nil {
		t.Error("unknown value accepted")
	}
}

func TestServiceUsesOptionPolicy(t *testing.T) {
	s := NewService(nil)
	owner := uuid.New()
	ctx := context.Background()

	// no policy: only the built-in values
	if _, err := s.validateDifficulty(ctx, owner, sp("expert")); err == nil {
		t.Error("custom value accepted without a policy")
	}
	if v, err := s.validateDifficulty(ctx, owner, sp("hard")); err != nil || *v != "hard" {
		t.Errorf("built-in rejected: %v", err)
	}

	pol := &fakePolicy{allowed: map[string]map[string]bool{
		KindDifficulty:   {"expert": true, "hard": true},
		KindQuestionType: {"case_study": true},
	}}
	s.SetOptionPolicy(pol)
	if v, err := s.validateDifficulty(ctx, owner, sp("Expert")); err != nil || *v != "expert" {
		t.Errorf("custom difficulty: %v %v", v, err)
	}
	if _, err := s.validateDifficulty(ctx, owner, sp("easy")); err == nil {
		t.Error("a value the account does not have was accepted")
	}
	if v, err := s.validateQuestionType(ctx, owner, sp("case_study")); err != nil || *v != "case_study" {
		t.Errorf("custom type: %v %v", v, err)
	}
	if _, err := s.validateQuestionType(ctx, owner, sp("conceptual")); err == nil {
		t.Error("type outside the account list accepted")
	}
	if pol.owner != owner {
		t.Error("policy was not asked about the calling account")
	}
}

func TestOptionPolicyErrorPropagates(t *testing.T) {
	s := NewService(nil)
	boom := errors.New("db down")
	s.SetOptionPolicy(&fakePolicy{err: boom})
	if _, err := s.validateDifficulty(context.Background(), uuid.New(), sp("easy")); !errors.Is(err, boom) {
		t.Errorf("policy failure swallowed: %v", err)
	}
	// clearing a value needs no list, so it works even when the policy is unreachable
	if v, err := s.validateQuestionType(context.Background(), uuid.New(), nil); v != nil || err != nil {
		t.Errorf("clearing a value must not consult the policy: %v %v", v, err)
	}
}

func TestNormalizeListQueryUsesPolicy(t *testing.T) {
	s := NewService(nil)
	s.SetOptionPolicy(&fakePolicy{allowed: map[string]map[string]bool{KindDifficulty: {"expert": true}, KindQuestionType: {"case_study": true}}})
	ctx, owner := context.Background(), uuid.New()
	q, err := s.normalizeListQuery(ctx, owner, domain.ListQuery{Difficulty: "EXPERT", QuestionType: "case_study"})
	if err != nil || q.Difficulty != "expert" || q.QuestionType != "case_study" {
		t.Fatalf("%+v %v", q, err)
	}
	if _, err := s.normalizeListQuery(ctx, owner, domain.ListQuery{Difficulty: "easy"}); err == nil {
		t.Error("difficulty outside the account list accepted in a list query")
	}
	if _, err := s.normalizeListQuery(ctx, owner, domain.ListQuery{QuestionType: "conceptual"}); err == nil {
		t.Error("type outside the account list accepted in a list query")
	}
	// no filter: the policy is not consulted at all
	pol := &fakePolicy{}
	s.SetOptionPolicy(pol)
	if _, err := s.normalizeListQuery(ctx, owner, domain.ListQuery{}); err != nil || pol.calls != 0 {
		t.Errorf("unfiltered query consulted the policy: calls=%d err=%v", pol.calls, err)
	}
}
