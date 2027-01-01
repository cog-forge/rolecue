package bizsettings

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
)

func valid() Values {
	return Values{
		PracticePriceCoins: 5, InventorySlotPriceCoins: 1, InterviewSlotPriceCoins: 1,
		MarketplaceMinPriceCoins: 1, MarketplaceMaxPriceCoins: 1_000_000,
		CoreQuestions: 8, FollowUpsPerQuestion: 1, QuestionBankSize: 50, MinQuestionsPerTopic: 5,
		AbandonedSessionMinutes: 15, StaleRecordingGraceMinutes: 5,
		ReusableQuestionBankLimit: 100, MaxActiveJobPostings: 20, DailyAIActionsLimit: 100,
	}
}

func TestValidateAcceptsDefaultsAndEdges(t *testing.T) {
	if err := valid().Validate(); err != nil {
		t.Fatalf("defaults must be valid: %v", err)
	}
	for _, f := range Fields() {
		for _, edge := range []int32{f.Bound.Min, f.Bound.Max} {
			v := valid()
			setField(&v, f.Key, edge)
			if f.Key == "marketplace_min_price_coins" && edge > v.MarketplaceMaxPriceCoins {
				continue
			}
			// The cross-field rules need the partner field to follow an edge.
			switch {
			case f.Key == "question_bank_size":
				v.CoreQuestions = min(v.CoreQuestions, edge)
			case f.Key == "clarifications_per_question":
				v.ClarificationsPerSession = max(v.ClarificationsPerSession, edge)
			}
			if err := v.Validate(); err != nil {
				t.Errorf("%s=%d should be accepted: %v", f.Key, edge, err)
			}
		}
	}
}

func TestValidateRejectsOutOfBounds(t *testing.T) {
	for _, f := range Fields() {
		for _, bad := range []int32{f.Bound.Min - 1, f.Bound.Max + 1} {
			v := valid()
			setField(&v, f.Key, bad)
			if err := v.Validate(); err == nil {
				t.Errorf("%s=%d should be rejected", f.Key, bad)
			}
		}
	}
}

func TestValidateMarketplaceRange(t *testing.T) {
	v := valid()
	v.MarketplaceMinPriceCoins, v.MarketplaceMaxPriceCoins = 50, 49
	if err := v.Validate(); err == nil {
		t.Fatal("min above max must be rejected")
	}
	v.MarketplaceMinPriceCoins, v.MarketplaceMaxPriceCoins = 50, 50
	if err := v.Validate(); err != nil {
		t.Fatalf("min equal to max is a valid single price: %v", err)
	}
}

func TestValidateRejectsContradictoryPairs(t *testing.T) {
	for name, change := range map[string]func(*Values){
		"more core questions than the bank holds":  func(v *Values) { v.CoreQuestions, v.QuestionBankSize = 20, 5 },
		"a topic minimum above the bank":           func(v *Values) { v.CoreQuestions, v.MinQuestionsPerTopic, v.QuestionBankSize = 5, 20, 5 },
		"clarifications per question over the cap": func(v *Values) { v.ClarificationsPerQuestion, v.ClarificationsPerSession = 5, 0 },
	} {
		v := valid()
		change(&v)
		if err := v.Validate(); err == nil {
			t.Errorf("%s must be rejected", name)
		}
	}
}

func TestDefaultsCarryTheStartupConfig(t *testing.T) {
	cfg := &config.Config{}
	cfg.Interview.QuestionLimit = 4
	cfg.Interview.FollowUpLimit = 0
	cfg.QuestionBank.Size = 20
	cfg.Jobs.AbandonedSessions.Timeout = 90 * time.Second
	cfg.Jobs.StaleRecordings.Grace = 5 * time.Minute
	v := Defaults(cfg)
	// A startup follow-up limit of 0 still asks one: follow-ups cannot be off (KAN-392).
	if v.CoreQuestions != 4 || v.FollowUpsPerQuestion != 1 || v.QuestionBankSize != 20 {
		t.Errorf("config values not carried: %+v", v)
	}
	if !v.AdaptiveInterview {
		t.Error("the early stop must be on by default")
	}
	if v.VoiceInterrupt {
		t.Error("voice interruption must be off by default (KAN-419)")
	}
	if v.AbandonedSessionMinutes != 2 {
		t.Errorf("90s must round up to 2 minutes, got %d", v.AbandonedSessionMinutes)
	}
	if v.StaleRecordingGraceMinutes != 5 {
		t.Errorf("grace = %d", v.StaleRecordingGraceMinutes)
	}
	if v.PracticePriceCoins != 5 || v.InventorySlotPriceCoins != 1 || v.InterviewSlotPriceCoins != 20 {
		t.Errorf("prices must keep today's constants: %+v", v)
	}
}

func TestDefaultsFallBackWhenConfigIsUnset(t *testing.T) {
	v := Defaults(&config.Config{})
	if v.CoreQuestions != 8 || v.AbandonedSessionMinutes != 15 || v.StaleRecordingGraceMinutes != 5 {
		t.Errorf("unset config must fall back to the code defaults: %+v", v)
	}
	if d := v.AbandonTimeout(); d != 15*time.Minute {
		t.Errorf("AbandonTimeout = %v", d)
	}
}

func TestPrices(t *testing.T) {
	p := valid().Prices()
	if p.PracticeCoins != 5 || p.InterviewSlotCoins != 1 || p.AvatarSlotCoins != 1 {
		t.Errorf("prices = %+v", p)
	}
	if p.MarketplaceMinCoins != 1 || p.MarketplaceMaxCoins != 1_000_000 {
		t.Errorf("marketplace range = %+v", p)
	}
}

func TestCachedServesDefaultsThenSavedThenCaches(t *testing.T) {
	defaults := valid()
	saved := valid()
	saved.PracticePriceCoins = 9
	var calls atomic.Int32
	found := false
	cache := NewCached(func(context.Context) (Values, bool, error) {
		calls.Add(1)
		return saved, found, nil
	}, defaults, time.Minute)
	now := time.Unix(1000, 0)
	cache.now = func() time.Time { return now }

	if got := cache.Current(context.Background()); got.PracticePriceCoins != 5 {
		t.Fatalf("nothing saved must serve the defaults, got %d", got.PracticePriceCoins)
	}
	found = true
	if got := cache.Current(context.Background()); got.PracticePriceCoins != 5 || calls.Load() != 1 {
		t.Fatalf("a fresh cache must not reload (calls=%d)", calls.Load())
	}
	now = now.Add(2 * time.Minute)
	if got := cache.Current(context.Background()); got.PracticePriceCoins != 9 || calls.Load() != 2 {
		t.Fatalf("an expired cache must reload (got %d, calls=%d)", got.PracticePriceCoins, calls.Load())
	}
}

func TestCachedKeepsLastGoodValueWhenTheReadFails(t *testing.T) {
	defaults := valid()
	good := valid()
	good.CoreQuestions = 4
	fail := false
	cache := NewCached(func(context.Context) (Values, bool, error) {
		if fail {
			return Values{}, false, errors.New("db down")
		}
		return good, true, nil
	}, defaults, time.Minute)
	now := time.Unix(1000, 0)
	cache.now = func() time.Time { return now }

	if got := cache.Current(context.Background()); got.CoreQuestions != 4 {
		t.Fatalf("first read = %d", got.CoreQuestions)
	}
	fail = true
	now = now.Add(2 * time.Minute)
	if got := cache.Current(context.Background()); got.CoreQuestions != 4 {
		t.Fatalf("a failed read must keep the last good value, got %d", got.CoreQuestions)
	}
}

func TestCachedFirstReadFailureServesDefaults(t *testing.T) {
	cache := NewCached(func(context.Context) (Values, bool, error) { return Values{}, false, errors.New("db down") }, valid(), time.Minute)
	if got := cache.Current(context.Background()); got != valid() {
		t.Fatalf("a failure before any good read must serve the defaults, got %+v", got)
	}
}

func TestCachedSetAppliesAtOnce(t *testing.T) {
	cache := NewCached(func(context.Context) (Values, bool, error) { return valid(), true, nil }, valid(), time.Minute)
	cache.Current(context.Background())
	changed := valid()
	changed.PracticePriceCoins = 12
	cache.Set(changed)
	if got := cache.Current(context.Background()); got.PracticePriceCoins != 12 {
		t.Fatalf("Set must apply at once, got %d", got.PracticePriceCoins)
	}
}

func TestStaticSource(t *testing.T) {
	var s Source = Static(valid())
	if s.Current(context.Background()).CoreQuestions != 8 {
		t.Fatal("static source must return its value")
	}
}

func setField(v *Values, key string, n int32) {
	switch key {
	case "practice_price_coins":
		v.PracticePriceCoins = n
	case "inventory_slot_price_coins":
		v.InventorySlotPriceCoins = n
	case "interview_slot_price_coins":
		v.InterviewSlotPriceCoins = n
	case "marketplace_min_price_coins":
		v.MarketplaceMinPriceCoins = n
	case "marketplace_max_price_coins":
		v.MarketplaceMaxPriceCoins = n
	case "core_questions":
		v.CoreQuestions = n
	case "follow_ups_per_question":
		v.FollowUpsPerQuestion = n
	case "question_bank_size":
		v.QuestionBankSize = n
	case "min_questions_per_topic":
		v.MinQuestionsPerTopic = n
	case "abandoned_session_minutes":
		v.AbandonedSessionMinutes = n
	case "stale_recording_grace_minutes":
		v.StaleRecordingGraceMinutes = n
	case "reusable_question_bank_limit":
		v.ReusableQuestionBankLimit = n
	case "max_active_job_postings":
		v.MaxActiveJobPostings = n
	case "daily_ai_actions_limit":
		v.DailyAIActionsLimit = n
	case "clarifications_per_question":
		v.ClarificationsPerQuestion = n
	case "clarifications_per_session":
		v.ClarificationsPerSession = n
	}
}
