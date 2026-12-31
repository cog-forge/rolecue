package domain_test

import (
	"strings"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

func TestStatusGuards(t *testing.T) {
	type row struct {
		status                                                      domain.Status
		edit, submit, delist, approve, reject, suspend, purchasable bool
	}
	for _, r := range []row{
		{domain.StatusDraft, true, true, false, false, false, false, false},
		{domain.StatusPending, false, false, false, true, true, false, false},
		{domain.StatusActive, false, false, true, false, false, true, true},
		{domain.StatusRejected, true, true, false, false, false, false, false},
		{domain.StatusDelisted, false, false, false, false, false, false, false},
		{domain.StatusSuspended, false, false, false, false, false, false, false},
	} {
		got := row{r.status, r.status.CanEdit(), r.status.CanSubmit(), r.status.CanDelist(), r.status.CanApprove(), r.status.CanReject(), r.status.CanSuspend(), r.status.Purchasable()}
		if got != r {
			t.Errorf("%s: got %+v want %+v", r.status, got, r)
		}
	}
	if domain.Status("nope").Valid() || !domain.StatusSuspended.Valid() {
		t.Error("Valid must accept only the six statuses")
	}
}

func valid() domain.Payload {
	desc := "  A calm interviewer  "
	return domain.Payload{Title: "  Alex  ", Description: &desc, DefaultPersonality: " Calm, asks one question at a time. ", PriceCoins: 20}
}

func TestPayloadNormalizeTrims(t *testing.T) {
	p, err := valid().Normalize()
	if err != nil {
		t.Fatal(err)
	}
	if p.Title != "Alex" || *p.Description != "A calm interviewer" || p.DefaultPersonality != "Calm, asks one question at a time." {
		t.Errorf("not trimmed: %+v", p)
	}
	blank := "   "
	in := valid()
	in.Description = &blank
	if p, err = in.Normalize(); err != nil || p.Description != nil {
		t.Errorf("blank description must become nil, got %v %v", p.Description, err)
	}
}

func TestPayloadNormalizeBounds(t *testing.T) {
	long := func(n int) string { return string([]rune(strings.Repeat("áêôiu", n))[:n]) }
	for name, mutate := range map[string]func(*domain.Payload){
		"empty title":      func(p *domain.Payload) { p.Title = " " },
		"long title":       func(p *domain.Payload) { p.Title = long(101) },
		"long description": func(p *domain.Payload) { d := long(2001); p.Description = &d },
		"empty persona":    func(p *domain.Payload) { p.DefaultPersonality = "" },
		"long persona":     func(p *domain.Payload) { p.DefaultPersonality = long(2001) },
		"zero price":       func(p *domain.Payload) { p.PriceCoins = 0 },
		"negative price":   func(p *domain.Payload) { p.PriceCoins = -1 },
		"huge price":       func(p *domain.Payload) { p.PriceCoins = 1_000_001 },
	} {
		p := valid()
		mutate(&p)
		if _, err := p.Normalize(); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: want validation error, got %v", name, err)
		}
	}
	for _, edge := range []func(*domain.Payload){
		func(p *domain.Payload) { p.Title = long(100) },
		func(p *domain.Payload) { p.PriceCoins = 1 },
		func(p *domain.Payload) { p.PriceCoins = 1_000_000 },
	} {
		p := valid()
		edge(&p)
		if _, err := p.Normalize(); err != nil {
			t.Errorf("edge must pass: %v", err)
		}
	}
}

// A listing is what buyers read, so symbols and mashed keys are refused in every text (D395).
func TestPayloadNormalizeWantsRealWords(t *testing.T) {
	for name, tc := range map[string]struct {
		title, description, personality string
		field                           string // the refused field, "" when the payload passes
	}{
		"English":                {"Mia 2.0", "A calm mentor", "Asks one question at a time.", ""},
		"Vietnamese":             {"Hạ", "Thân thiện, dễ gần", "Hỏi từng câu, gợi mở và lắng nghe.", "title"},
		"Vietnamese with a name": {"Chị Hạ", "Thân thiện, dễ gần", "Hỏi từng câu, gợi mở và lắng nghe.", ""},
		"no description":         {"Mia", " ", "Asks one question at a time.", ""},
		"dots everywhere":        {".", ".", ".", "title"},
		"title of symbols":       {"......", "A calm mentor", "Asks one question at a time.", "title"},
		"title of one letter":    {"aaaaaa", "A calm mentor", "Asks one question at a time.", "title"},
		"title of digits":        {"12345", "A calm mentor", "Asks one question at a time.", "title"},
		"short title":            {"ab", "A calm mentor", "Asks one question at a time.", "title"},
		"description of dots":    {"Mia", "............", "Asks one question at a time.", "description"},
		"short description":      {"Mia", "nice", "Asks one question at a time.", "description"},
		"short personality":      {"Mia", "A calm mentor", "calm", "default_personality"},
		"personality of symbols": {"Mia", "A calm mentor", "-------------------------", "default_personality"},
		"mashed keys":            {"Mia", "A calm mentor", "asdf asdf asdf asdf asdf", "default_personality"},
	} {
		p := domain.Payload{Title: tc.title, Description: &tc.description, DefaultPersonality: tc.personality, PriceCoins: 5}
		_, err := p.Normalize()
		if tc.field == "" {
			if err != nil {
				t.Errorf("%s: %v", name, err)
			}
			continue
		}
		if !apperror.IsCode(err, apperror.CodeValidation) || !strings.Contains(err.Error(), tc.field+" ") {
			t.Errorf("%s: want a validation error about %s, got %v", name, tc.field, err)
		}
	}
	p := valid()
	p.Title = "Calm\n  mentor"
	if p, err := p.Normalize(); err != nil || p.Title != "Calm mentor" {
		t.Errorf("a title is one line, got %q %v", p.Title, err)
	}
}

func TestNormalizeReason(t *testing.T) {
	if r, err := domain.NormalizeReason("  too blurry "); err != nil || r != "too blurry" {
		t.Errorf("got %q %v", r, err)
	}
	for _, bad := range []string{"", "  ", strings.Repeat("x", 2001)} {
		if _, err := domain.NormalizeReason(bad); !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%d chars: want validation error, got %v", len(bad), err)
		}
	}
}

func TestNormalizeWithinAppliesTheConfiguredPriceRange(t *testing.T) {
	p := valid()
	p.PriceCoins = 20
	for name, tc := range map[string]struct {
		min, max int32
		ok       bool
	}{
		"inside":          {10, 50, true},
		"at the minimum":  {20, 50, true},
		"at the maximum":  {1, 20, true},
		"below the min":   {21, 50, false},
		"above the max":   {1, 19, false},
		"single price in": {20, 20, true},
	} {
		_, err := p.NormalizeWithin(tc.min, tc.max)
		if (err == nil) != tc.ok {
			t.Errorf("%s: err = %v, want ok=%v", name, err, tc.ok)
		}
		if err != nil && !apperror.IsCode(err, apperror.CodeValidation) {
			t.Errorf("%s: want a validation error, got %v", name, err)
		}
	}
	_, err := p.NormalizeWithin(30, 40)
	if err == nil || !strings.Contains(err.Error(), "between 30 and 40") {
		t.Errorf("the message must name the configured range, got %v", err)
	}
}

// Normalize keeps the hard limits, so a caller that does not know the range cannot exceed the database CHECK.
func TestNormalizeKeepsTheHardPriceLimits(t *testing.T) {
	for _, price := range []int32{0, domain.MaxPriceCoins + 1} {
		p := valid()
		p.PriceCoins = price
		if _, err := p.Normalize(); err == nil {
			t.Errorf("price %d must be refused", price)
		}
	}
}
