package provider

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

func TestDecodeRephrase(t *testing.T) {
	for content, want := range map[string]string{
		`{"text":"What would you do to keep one caller from flooding the service?"}`: "What would you do to keep one caller from flooding the service?",
		" {\"text\":\"  Say it again, simply.  \"} \n":                               "Say it again, simply.",
	} {
		if got, err := decodeRephrase(content); err != nil || got != want {
			t.Errorf("decodeRephrase(%q) = %q, %v; want %q", content, got, err, want)
		}
	}
	for _, content := range []string{
		``, `text`, "```json\n{\"text\":\"x\"}\n```", `{"text":""}`, `{}`, `{"text":null}`,
		`{"text":"x","reason":"y"}`, `{"text":"x"}{"text":"y"}`, `["x"]`,
	} {
		if got, err := decodeRephrase(content); !errors.Is(err, domain.ErrInvalidRephrase) || got != "" {
			t.Errorf("decodeRephrase(%q) = %q, %v; want ErrInvalidRephrase", content, got, err)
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
	if err != nil || got == "" {
		t.Fatalf("Clarify = %q, %v", got, err)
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
		if got, err := c.Clarify(context.Background(), in); !errors.Is(err, domain.ErrInvalidRephrase) || got != "" {
			t.Errorf("reply %q: got %q, %v", reply, got, err)
		}
	}
	if _, err := NewClarifier(nil); err == nil {
		t.Fatal("a nil model must be refused")
	}
}
