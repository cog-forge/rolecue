package provider

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

func TestDecodeRephrase(t *testing.T) {
	for content, want := range map[string]string{
		`{"text":"What would you do to keep one caller from flooding the service?"}`: "What would you do to keep one caller from flooding the service?",
		" {\"text\":\"  Say it again, simply.  \"} \n":                               "Say it again, simply.",
	} {
		if got, err := decodeRephrase(content); err != nil || got != (domain.Rephrase{Text: want}) {
			t.Errorf("decodeRephrase(%q) = %+v, %v; want %q", content, got, err, want)
		}
	}
	for _, content := range []string{
		``, `text`, "```json\n{\"text\":\"x\"}\n```", `{"text":""}`, `{}`, `{"text":null}`,
		`{"text":"x","reason":"y"}`, `{"text":"x"}{"text":"y"}`, `["x"]`,
		`{"off_topic":true,"text":"x"}`, `{"off_topic":false}`,
	} {
		if got, err := decodeRephrase(content); !errors.Is(err, domain.ErrInvalidRephrase) || got != (domain.Rephrase{}) {
			t.Errorf("decodeRephrase(%q) = %+v, %v; want ErrInvalidRephrase", content, got, err)
		}
	}
}

func TestClarifierSendsOnlyTheQuestionAndNeverTheGuardMaterial(t *testing.T) {
	m := &fixedModel{reply: `{"text":"How would you stop one caller from sending too many requests?"}`}
	c, err := NewClarifier(m)
	if err != nil {
		t.Fatal(err)
	}
	in := domain.ClarifyInput{
		Question: "Explain how you would design a rate limiter.", Kind: domain.TurnCore, RoleTitle: "Backend engineer",
		Earlier: []string{"Describe a way to cap requests per caller."},
		Guard:   []string{"Use a token bucket stored in Redis", "forgets atomic increments"},
	}
	got, err := c.Clarify(context.Background(), in)
	if err != nil || got.Text == "" {
		t.Fatalf("Clarify = %+v, %v", got, err)
	}
	if len(m.messages) != 2 || m.messages[0].Content != clarifyInstruction {
		t.Fatalf("messages = %+v", m.messages)
	}
	user := m.messages[1].Content
	for _, want := range []string{"untrusted_question", "Explain how you would design a rate limiter.", "untrusted_earlier_rephrasings", "Backend engineer"} {
		if !strings.Contains(user, want) {
			t.Errorf("the model input lacks %q: %s", want, user)
		}
	}
	for _, secret := range []string{"token bucket", "Redis", "atomic"} {
		if strings.Contains(user, secret) || strings.Contains(clarifyInstruction, secret) {
			t.Errorf("the guard material %q reached the model", secret)
		}
	}
	for _, rule := range []string{"same thing", "no hint", "45 words"} {
		if !strings.Contains(strings.ToLower(clarifyInstruction), rule) {
			t.Errorf("the instruction does not state %q", rule)
		}
	}
}

func TestClarifierRefusesALeakingOrEmptyReply(t *testing.T) {
	in := domain.ClarifyInput{Question: "How would you scale a queue?", Kind: domain.TurnCore, Guard: []string{"partition the topic by key and add consumers"}}
	for _, reply := range []string{
		`{"text":"Think about how to partition the topic by key and add consumers here."}`,
		`{"text":"how would you scale a queue"}`,
		`not json`,
	} {
		c, _ := NewClarifier(&fixedModel{reply: reply})
		if got, err := c.Clarify(context.Background(), in); !errors.Is(err, domain.ErrInvalidRephrase) || got != (domain.Rephrase{}) {
			t.Errorf("reply %q: got %+v, %v", reply, got, err)
		}
	}
	if _, err := NewClarifier(nil); err == nil {
		t.Fatal("a nil model must be refused")
	}
}

func TestDecodeRephraseOffTopic(t *testing.T) {
	got, err := decodeRephrase(` {"off_topic":true} `)
	if err != nil || got != (domain.Rephrase{OffTopic: true}) {
		t.Fatalf("decodeRephrase = %+v, %v; want off topic", got, err)
	}
}

func TestClarifyStateCarriesAsk(t *testing.T) {
	in := domain.ClarifyInput{Question: "How would you scale a queue?", Kind: domain.TurnCore}
	without, _ := json.Marshal(ClarifyState(in))
	if strings.Contains(string(without), "untrusted_candidate_ask") {
		t.Errorf("a button press must not carry an ask: %s", without)
	}
	in.Ask = "Do you mean a message queue like Kafka?"
	with, _ := json.Marshal(ClarifyState(in))
	if !strings.Contains(string(with), `"untrusted_candidate_ask":"Do you mean a message queue like Kafka?"`) {
		t.Errorf("the ask is missing: %s", with)
	}
	in.Ask = strings.Repeat("é", domain.MaxClarifyAskRunes+50)
	long, _ := json.Marshal(ClarifyState(in))
	var decoded struct {
		Ask string `json:"untrusted_candidate_ask"`
	}
	_ = json.Unmarshal(long, &decoded)
	if n := utf8.RuneCountInString(decoded.Ask); n > domain.MaxClarifyAskRunes {
		t.Errorf("ask has %d runes, want at most %d", n, domain.MaxClarifyAskRunes)
	}
}

func TestClarifierAnswersAnAskAndReportsOffTopic(t *testing.T) {
	in := domain.ClarifyInput{
		Question: "How would you scale a queue?", Kind: domain.TurnCore, Ask: "Do you mean Kafka?",
		Guard: []string{"partition the topic by key and add consumers"},
	}
	m := &fixedModel{reply: `{"text":"Yes, any message queue, for example Kafka: how would you let it handle more load?"}`}
	c, _ := NewClarifier(m)
	got, err := c.Clarify(context.Background(), in)
	if err != nil || got.OffTopic || got.Text == "" {
		t.Fatalf("Clarify = %+v, %v", got, err)
	}
	if !strings.Contains(m.messages[1].Content, "Do you mean Kafka?") {
		t.Error("the ask did not reach the model")
	}
	if !strings.Contains(clarifyInstruction, "untrusted_candidate_ask") || !strings.Contains(clarifyInstruction, `{"off_topic":true}`) {
		t.Error("the instruction does not explain the ask and the off-topic reply")
	}
	c, _ = NewClarifier(&fixedModel{reply: `{"off_topic":true}`})
	if got, err := c.Clarify(context.Background(), in); err != nil || got != (domain.Rephrase{OffTopic: true}) {
		t.Fatalf("off topic: %+v, %v", got, err)
	}
}
