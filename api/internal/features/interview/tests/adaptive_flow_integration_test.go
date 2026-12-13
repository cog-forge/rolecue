//go:build integration

package tests

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
)

// The adaptive flow of KAN-394 through the real service and database: a scripted signaler labels each core
// question, and the questions the Candidate is asked are read back with their difficulty. The expectations are
// the scenarios of spec/SPEC-KAN-391-interview-policy.md.

// labelScript labels core question N with labels[N-1]; SignalNone is a model failure.
type labelScript struct {
	mu     sync.Mutex
	labels []domain.Signal
}

func (l *labelScript) Signal(_ context.Context, in domain.SignalContext) (domain.Signal, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if int(in.QuestionNumber) > len(l.labels) || l.labels[in.QuestionNumber-1] == domain.SignalNone {
		return domain.SignalNone, errors.New("model unavailable")
	}
	return l.labels[in.QuestionNumber-1], nil
}

// toggle is a settings source the test flips between two questions, like an Admin save.
type toggle struct {
	mu       sync.Mutex
	adaptive bool
}

func (g *toggle) Current(context.Context) bizsettings.Values {
	g.mu.Lock()
	defer g.mu.Unlock()
	return bizsettings.Values{AdaptiveInterview: g.adaptive, CoreQuestions: 4, FollowUpsPerQuestion: 1}
}

func (g *toggle) set(on bool) {
	g.mu.Lock()
	g.adaptive = on
	g.mu.Unlock()
}

// withBank gives every planned position an easy variant and, except at noHard, a hard one.
func (f adaptiveFixture) withBank(noHard int) {
	for position := 1; position <= len(f.planned); position++ {
		f.variant("easy", position)
		if position != noHard {
			f.variant("hard", position)
		}
	}
}

func (f adaptiveFixture) difficultyOf(text string) string {
	f.s.t.Helper()
	var difficulty string
	if err := f.s.pool.QueryRow(f.ctx, `SELECT difficulty FROM public.core_questions WHERE content = $1 AND jd_id = $2`, text, f.jd).Scan(&difficulty); err != nil {
		f.s.t.Fatalf("question %q: %v", text, err)
	}
	return difficulty
}

// deliver asks the next question the way the live engine does and returns it.
func (f adaptiveFixture) deliver(t *testing.T) domain.Delivery {
	t.Helper()
	delivery, err := f.svc.Deliver(f.ctx, f.candidate, "candidate", f.interview)
	if err != nil {
		t.Fatal(err)
	}
	return delivery
}

// answer stores an answer to the open core question and lets the service settle it (no decider: the core
// question ends at once). It returns the error of the settle step, ErrInterviewCompleted after an early stop.
func (f adaptiveFixture) answer(t *testing.T, position int32) error {
	t.Helper()
	if _, err := f.svc.AppendTurn(f.ctx, f.candidate, "candidate", f.interview, position, "answer"); err != nil {
		t.Fatal(err)
	}
	_, err := f.svc.FollowUp(f.ctx, f.candidate, "candidate", f.interview)
	return err
}

// run plays the interview until it ends and returns the difficulty each asked question has.
func (f adaptiveFixture) run(t *testing.T) []string {
	t.Helper()
	var asked []string
	for position := int32(1); position <= int32(len(f.planned)); position++ {
		delivery, err := f.svc.Deliver(f.ctx, f.candidate, "candidate", f.interview)
		if errors.Is(err, domain.ErrInterviewCompleted) {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		asked = append(asked, f.difficultyOf(delivery.Question.Text))
		if err := f.answer(t, position); errors.Is(err, domain.ErrInterviewCompleted) {
			break
		} else if err != nil {
			t.Fatal(err)
		}
	}
	return asked
}

func scripted(labels ...domain.Signal) func(*service.Service) {
	return func(svc *service.Service) { svc.SetSignaler(&labelScript{labels: labels}) }
}

func TestAdaptiveScenariosThroughTheRealService(t *testing.T) {
	const none = domain.SignalNone
	cases := []struct {
		name   string
		labels []domain.Signal
		noHard int
		want   []string
	}{
		{"2 weak then strong twice", []domain.Signal{domain.SignalWeak, domain.SignalStrong, domain.SignalStrong, none}, 0,
			[]string{"medium", "easy", "easy", "medium"}},
		{"3 four strong", []domain.Signal{domain.SignalStrong, domain.SignalStrong, domain.SignalStrong, domain.SignalStrong}, 0,
			[]string{"medium", "medium", "hard", "hard"}},
		{"5 a missing label holds the step", []domain.Signal{domain.SignalWeak, none, domain.SignalWeak, domain.SignalWeak}, 0,
			[]string{"medium", "easy", "easy", "easy"}},
		{"8 no hard variant for Q3", []domain.Signal{domain.SignalStrong, domain.SignalStrong, domain.SignalStrong, domain.SignalAdequate}, 3,
			[]string{"medium", "medium", "medium", "hard"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := newAdaptiveFixtureOf(t, 4, scripted(c.labels...))
			f.withBank(c.noHard)
			if got := f.run(t); !slices.Equal(got, c.want) {
				t.Fatalf("asked at %v, want %v", got, c.want)
			}
		})
	}
}

func TestThreeWeakAnswersStopTheSessionAndNoFourthPositionIsDecided(t *testing.T) {
	f := newAdaptiveFixtureOf(t, 4, scripted(domain.SignalWeak, domain.SignalWeak, domain.SignalWeak, domain.SignalWeak))
	f.withBank(0)
	if got, want := f.run(t), []string{"medium", "easy", "easy"}; !slices.Equal(got, want) {
		t.Fatalf("asked at %v, want %v", got, want)
	}
	if _, reason := f.s.ended(f.interview); reason == nil || *reason != string(domain.EndStoppedEarly) {
		t.Fatalf("end reason = %v, want stopped_early", reason)
	}
	if got := f.stored(4); got.reason != "" || got.asked != f.planned[3] {
		t.Fatalf("position 4 = %+v, want the plan untouched", got)
	}
}

func TestASkippedQuestionLowersTheNextOne(t *testing.T) {
	f := newAdaptiveFixtureOf(t, 4, scripted())
	f.withBank(0)
	first := f.deliver(t)
	if _, err := f.svc.Skip(f.ctx, f.candidate, "candidate", f.interview, *first.Question); err != nil {
		t.Fatal(err)
	}
	next := f.deliver(t)
	if got := f.difficultyOf(next.Question.Text); got != "easy" {
		t.Fatalf("the question after a skip is %s, want easy", got)
	}
	if got := f.stored(2); got.reason != "easier" || got.step != "easy" {
		t.Fatalf("position 2 = %+v", got)
	}
}

func TestAChosenQuestionSurvivesReconnectsAndLateLabels(t *testing.T) {
	f := newAdaptiveFixtureOf(t, 4, scripted(domain.SignalWeak))
	f.withBank(0)
	f.deliver(t)
	if err := f.answer(t, 1); err != nil {
		t.Fatal(err)
	}
	first := f.deliver(t)
	peeked, err := f.svc.Peek(f.ctx, f.candidate, "candidate", f.interview)
	if err != nil {
		t.Fatal(err)
	}
	// The label is stored again, differently, as a retried or late call could.
	if err := f.repo.SaveSignal(f.ctx, f.candidate, f.interview, 1, domain.SignalStrong, domain.SignalFromModel); err != nil {
		t.Fatal(err)
	}
	again := f.deliver(t)
	if first.Question.Text != peeked.Question.Text || first.Question.Text != again.Question.Text {
		t.Fatalf("the question changed: %q, %q, %q", first.Question.Text, peeked.Question.Text, again.Question.Text)
	}
	if f.difficultyOf(first.Question.Text) != "easy" {
		t.Fatalf("position 2 is %s, want the easy variant", f.difficultyOf(first.Question.Text))
	}
}

func TestTheAdminSwitchOffAsksExactlyThePlanButStillStoresLabels(t *testing.T) {
	source := &toggle{adaptive: false}
	f := newAdaptiveFixtureOf(t, 4, func(svc *service.Service) {
		svc.SetSettingsSource(source)
		svc.SetSignaler(&labelScript{labels: []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak, domain.SignalStrong}})
	})
	f.withBank(0)
	if got, want := f.run(t), []string{"medium", "medium", "medium", "medium"}; !slices.Equal(got, want) {
		t.Fatalf("asked at %v, want the whole plan", got)
	}
	if n := f.s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND signal IS NOT NULL`, f.interview); n != 4 {
		t.Fatalf("%d labels stored, want 4", n)
	}
	if n := f.s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND choice_reason IS NOT NULL`, f.interview); n != 0 {
		t.Fatalf("%d positions carry a decision with the switch off", n)
	}
}

func TestTurningTheSwitchOffKeepsTheChoicesAlreadyMade(t *testing.T) {
	source := &toggle{adaptive: true}
	f := newAdaptiveFixtureOf(t, 4, func(svc *service.Service) {
		svc.SetSettingsSource(source)
		svc.SetSignaler(&labelScript{labels: []domain.Signal{domain.SignalWeak, domain.SignalWeak, domain.SignalWeak, domain.SignalWeak}})
	})
	f.withBank(0)
	f.deliver(t)
	if err := f.answer(t, 1); err != nil {
		t.Fatal(err)
	}
	second := f.deliver(t)
	source.set(false)
	if err := f.answer(t, 2); err != nil {
		t.Fatal(err)
	}
	third := f.deliver(t)
	if got := f.difficultyOf(second.Question.Text); got != "easy" {
		t.Fatalf("position 2 is %s, want the easy choice made while the switch was on", got)
	}
	if got := f.difficultyOf(third.Question.Text); got != "medium" || third.Question.Text != f.s.contentOf(f.planned[2]) {
		t.Fatalf("position 3 is %s, want the planned question once the switch went off", got)
	}
}

func TestTheTimeLimitStillEndsAnAdaptiveRecruitmentSession(t *testing.T) {
	ctx, pool := openPool(t)
	s := newSeed(t, ctx, pool)
	svc, _ := lifecycleService(t, pool, 3)
	svc.SetSignaler(&labelScript{labels: []domain.Signal{domain.SignalWeak}})
	limit := int32(10)
	candidate, _, interview := s.timedRecruitment(svc, &limit)
	if _, err := svc.Deliver(ctx, candidate, "candidate", interview); err != nil {
		t.Fatal(err)
	}
	s.askedAgo(interview, 11*time.Minute)
	if _, err := svc.AppendTurn(ctx, candidate, "candidate", interview, 1, "answer"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.FollowUp(ctx, candidate, "candidate", interview); !errors.Is(err, domain.ErrInterviewCompleted) {
		t.Fatalf("FollowUp = %v, want the session ended by its time limit", err)
	}
	if _, reason := s.ended(interview); reason == nil || *reason != string(domain.EndTimedOut) {
		t.Fatalf("end reason = %v, want timed_out", reason)
	}
	if n := s.count(`SELECT count(*) FROM public.interview_questions WHERE interview_id = $1 AND choice_reason IS NOT NULL`, interview); n != 0 {
		t.Fatalf("%d positions decided after the time was up", n)
	}
}
