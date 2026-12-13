package ai

import (
	"context"
	"strings"
	"testing"
)

const optItemJSON = `{"items":[{"core_question_id":"00000000-0000-4000-8000-000000000001","difficulty":"%s","question_type":"%s","tags":[],"semantic_score":0}]}`

func parseWith(t *testing.T, diff, typ string, o ...ClassifyOptions) BankClassifyResult {
	t.Helper()
	raw := strings.NewReplacer("%s", "").Replace(optItemJSON)
	raw = strings.Replace(optItemJSON, "%s", diff, 1)
	raw = strings.Replace(raw, "%s", typ, 1)
	out, err := parseBankClassifierJSON(raw, nil, nil, o...)
	if err != nil || len(out) != 1 {
		t.Fatalf("parse: %v %v", out, err)
	}
	for _, r := range out {
		return r
	}
	return BankClassifyResult{}
}

func TestClassifierBuiltInValuesWithoutOptions(t *testing.T) {
	r := parseWith(t, "hard", "debugging")
	if r.Difficulty == nil || *r.Difficulty != "hard" || r.QuestionType == nil || *r.QuestionType != "debugging" {
		t.Errorf("built-ins must pass: %+v", r)
	}
	r = parseWith(t, "expert", "case_study")
	if r.Difficulty != nil || r.QuestionType != nil {
		t.Errorf("unknown values must be dropped without options: %+v", r)
	}
}

func TestClassifierAcceptsTheAccountsOwnValues(t *testing.T) {
	o := ClassifyOptions{
		Difficulties:  []ClassifyChoice{{Key: "easy"}, {Key: "expert", Name: "Expert", Description: "Staff level"}},
		QuestionTypes: []ClassifyChoice{{Key: "case_study"}},
	}
	r := parseWith(t, "expert", "case_study", o)
	if r.Difficulty == nil || *r.Difficulty != "expert" || r.QuestionType == nil || *r.QuestionType != "case_study" {
		t.Errorf("the account's values must be accepted: %+v", r)
	}
}

func TestClassifierRejectsValuesTheAccountDoesNotAllow(t *testing.T) {
	o := ClassifyOptions{Difficulties: []ClassifyChoice{{Key: "easy"}}, QuestionTypes: []ClassifyChoice{{Key: "case_study"}}}
	r := parseWith(t, "hard", "debugging", o) // hidden or removed built-ins are not allowed any more
	if r.Difficulty != nil || r.QuestionType != nil {
		t.Errorf("values outside the account's list must be dropped: %+v", r)
	}
}

func TestClassifyOptionsPrompt(t *testing.T) {
	if (ClassifyOptions{}).prompt() != "" {
		t.Error("no options, no prompt block")
	}
	p := ClassifyOptions{Difficulties: []ClassifyChoice{{Key: "expert", Name: "Expert", Description: " Staff level "}}}.prompt()
	for _, want := range []string{"ALLOWED DIFFICULTY VALUES", "expert | Expert | Staff level"} {
		if !strings.Contains(p, want) {
			t.Errorf("prompt lacks %q:\n%s", want, p)
		}
	}
	if strings.Contains(p, "QUESTION TYPE") {
		t.Error("an empty list must not be announced")
	}
}

func TestClassifyOptionsTravelInTheContext(t *testing.T) {
	o := ClassifyOptions{Difficulties: []ClassifyChoice{{Key: "expert"}}}
	got := classifyOptionsFrom(WithClassifyOptions(context.Background(), o))
	if len(got.Difficulties) != 1 || got.Difficulties[0].Key != "expert" {
		t.Errorf("context lost the options: %+v", got)
	}
	if len(classifyOptionsFrom(context.Background()).Difficulties) != 0 {
		t.Error("an empty context must give empty options")
	}
}
