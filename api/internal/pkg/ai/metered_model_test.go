package ai

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

// usageStore keeps what the recorder wrote.
type usageStore struct {
	mu       sync.Mutex
	finished []aiusage.Completion
	err      error
}

func (s *usageStore) Insert(context.Context, aiusage.Call) error { return s.err }
func (s *usageStore) Finish(_ context.Context, c aiusage.Completion) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.finished = append(s.finished, c)
	return s.err
}
func (s *usageStore) Defer(context.Context, uuid.UUID, string) error { return s.err }
func (s *usageStore) FindByRef(context.Context, string) (aiusage.Call, bool, error) {
	return aiusage.Call{}, false, s.err
}

func recording(store *usageStore) context.Context {
	return aiusage.WithRecorder(context.Background(), aiusage.NewRecorder(store))
}

type meteredReply struct {
	reply *schema.Message
	err   error
}

func (m meteredReply) Generate(context.Context, []*schema.Message, ...model.Option) (*schema.Message, error) {
	return m.reply, m.err
}
func (m meteredReply) Stream(context.Context, []*schema.Message, ...model.Option) (*schema.StreamReader[*schema.Message], error) {
	return nil, errors.New("no stream")
}

func reply(content string, prompt, cached, completion int) *schema.Message {
	return &schema.Message{Role: schema.Assistant, Content: content, ResponseMeta: &schema.ResponseMeta{Usage: &schema.TokenUsage{
		PromptTokens: prompt, CompletionTokens: completion, TotalTokens: prompt + completion,
		PromptTokenDetails: schema.PromptTokenDetails{CachedTokens: cached},
	}}}
}

func quantities(c aiusage.Completion) map[aiusage.Meter]int64 {
	out := map[aiusage.Meter]int64{}
	for _, q := range c.Quantities {
		out[q.Meter] = q.Thousandths / 1000
	}
	return out
}

func generate(t *testing.T, ctx context.Context, inner model.BaseChatModel) {
	t.Helper()
	_, _ = metered(inner, "groq", "m").Generate(ctx, nil)
}

func TestMeteredUsageSplit(t *testing.T) {
	s := &usageStore{}
	generate(t, recording(s), meteredReply{reply: reply("ok", 100, 30, 20)})
	got := quantities(s.finished[0])
	if s.finished[0].Status != aiusage.StatusSucceeded || got[aiusage.InputTokens] != 70 || got[aiusage.CachedInputTokens] != 30 || got[aiusage.OutputTokens] != 20 {
		t.Fatalf("%+v %v", s.finished[0], got)
	}
	if c := s.finished[0].Call; c.Provider != "groq" || c.Model != "m" {
		t.Fatalf("%+v", c)
	}
}

func TestMeteredCachedAbovePromptClampsInput(t *testing.T) {
	s := &usageStore{}
	generate(t, recording(s), meteredReply{reply: reply("ok", 10, 30, 1)})
	if got := quantities(s.finished[0]); got[aiusage.InputTokens] != 0 || got[aiusage.CachedInputTokens] != 30 {
		t.Fatalf("%v", got)
	}
}

func TestMeteredFailures(t *testing.T) {
	for name, c := range map[string]struct {
		err  error
		want aiusage.Status
	}{
		"rate limited": {&HTTPError{Status: 429}, aiusage.StatusFailed},
		"server":       {&HTTPError{Status: 502}, aiusage.StatusUnknown},
		"timeout":      {context.DeadlineExceeded, aiusage.StatusUnknown},
		"undecodable":  {ErrInvalidOutput, aiusage.StatusUnknown},
	} {
		s := &usageStore{}
		generate(t, recording(s), meteredReply{err: c.err})
		if got := s.finished[0]; got.Status != c.want || len(got.Quantities) != 0 {
			t.Errorf("%s: %+v", name, got)
		}
	}
	s := &usageStore{}
	generate(t, recording(s), meteredReply{reply: &schema.Message{Content: "no usage"}})
	if got := s.finished[0].Status; got != aiusage.StatusMissingUsage {
		t.Errorf("no usage: %s", got)
	}
}

func testRoute(task config.Task, models ...model.BaseChatModel) *Route {
	r := &Route{task: task, budget: time.Second}
	for _, m := range models {
		r.entries = append(r.entries, routeEntry{metered(m, "p", "m"), config.LLMConfig{Provider: "p", Model: "m", Timeout: time.Second}})
	}
	return r
}

func TestInvalidOutputThenFallbackIsTwoAttempts(t *testing.T) {
	s := &usageStore{}
	r := testRoute(config.TaskEvaluation, meteredReply{reply: reply("bad", 5, 0, 5)}, meteredReply{reply: reply("good", 5, 0, 5)})
	got, err := Run(recording(s), r, func(ctx context.Context, m model.BaseChatModel) (string, error) {
		msg, err := m.Generate(ctx, nil)
		if err != nil {
			return "", err
		}
		if msg.Content != "good" {
			return "", ErrInvalidOutput
		}
		return msg.Content, nil
	})
	if err != nil || got != "good" || len(s.finished) != 2 {
		t.Fatalf("%q %v finished %d", got, err, len(s.finished))
	}
	a, b := s.finished[0], s.finished[1]
	if a.Status != aiusage.StatusSucceeded || b.Status != aiusage.StatusSucceeded || a.Call.OperationID != b.Call.OperationID || a.Call.ID == b.Call.ID {
		t.Fatalf("%+v\n%+v", a, b)
	}
	if a.Call.Task != string(config.TaskEvaluation) {
		t.Fatalf("task = %s", a.Call.Task)
	}
}

func TestLegacyRouteRecordsTaskAndAnOuterLabelWins(t *testing.T) {
	call := func(ctx context.Context, m model.BaseChatModel) (string, error) {
		_, err := m.Generate(ctx, nil)
		return "", err
	}
	for ctxLabel, want := range map[string]string{"": "jd_extraction", "hiring_explanation": "hiring_explanation"} {
		s := &usageStore{}
		r := testRoute(config.TaskJD, meteredReply{reply: reply("ok", 1, 0, 1)})
		r.legacy = true
		ctx := recording(s)
		if ctxLabel != "" {
			ctx = aiusage.WithTask(ctx, ctxLabel)
		}
		if _, err := Run(ctx, r, call); err != nil {
			t.Fatal(err)
		}
		if got := s.finished[0].Call.Task; got != want {
			t.Errorf("task = %s, want %s", got, want)
		}
	}
}

func TestNewChatModelIsMetered(t *testing.T) {
	for _, provider := range []string{config.ProviderGroq, config.ProviderGemini} {
		m, err := NewChatModel(context.Background(), config.LLMConfig{Provider: provider, Model: "m", APIKey: "k", BaseURL: "http://127.0.0.1:1", Timeout: time.Second})
		if err != nil {
			t.Fatal(err)
		}
		logged, ok := m.(*loggedModel)
		if !ok {
			t.Fatalf("%s: %T", provider, m)
		}
		if _, ok := logged.inner.(*meteredModel); !ok {
			t.Errorf("%s inner = %T", provider, logged.inner)
		}
	}
}

func TestMeteredCanceledBeforeSendingRecordsNothing(t *testing.T) {
	s := &usageStore{}
	ctx, cancel := context.WithCancel(recording(s))
	cancel()
	_, _ = metered(meteredReply{err: context.Canceled}, "groq", "m").Generate(ctx, nil)
	if len(s.finished) != 0 {
		t.Fatalf("%+v", s.finished)
	}
}

func TestAICallSurvivesAFailingLedger(t *testing.T) {
	r := testRoute(config.TaskEvaluation, meteredReply{reply: reply("ok", 1, 0, 1)})
	got, err := Run(recording(&usageStore{err: errors.New("ledger down")}), r, func(ctx context.Context, m model.BaseChatModel) (string, error) {
		msg, err := m.Generate(ctx, nil)
		if err != nil {
			return "", err
		}
		return msg.Content, nil
	})
	if err != nil || got != "ok" {
		t.Fatalf("%q %v", got, err)
	}
}

// slowReply answers after most of the budget is gone.
type slowReply struct{ meteredReply }

func (m slowReply) Generate(ctx context.Context, in []*schema.Message, opts ...model.Option) (*schema.Message, error) {
	select {
	case <-time.After(600 * time.Millisecond):
		return m.meteredReply.Generate(ctx, in, opts...)
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

type hangingStore struct{ usageStore }

func (s *hangingStore) Insert(ctx context.Context, _ aiusage.Call) error {
	<-ctx.Done()
	return ctx.Err()
}
func (s *hangingStore) Finish(ctx context.Context, _ aiusage.Completion) error {
	<-ctx.Done()
	return ctx.Err()
}

func TestAHangingLedgerDoesNotCostAGoodReply(t *testing.T) {
	r := testRoute(config.TaskFollowUp, slowReply{meteredReply{reply: reply("ok", 1, 0, 1)}})
	r.budget = 1500 * time.Millisecond
	ctx := aiusage.WithRecorder(context.Background(), aiusage.NewRecorder(&hangingStore{}))
	got, err := Run(ctx, r, func(ctx context.Context, m model.BaseChatModel) (string, error) {
		msg, err := m.Generate(ctx, nil)
		if err != nil {
			return "", err
		}
		return msg.Content, nil
	})
	if err != nil || got != "ok" {
		t.Fatalf("%q %v", got, err)
	}
}
