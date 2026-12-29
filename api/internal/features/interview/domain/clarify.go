package domain

import (
	"errors"
	"fmt"
	"strings"
	"unicode"
)

// ClarifyMode tells where the words of a clarification come from (KAN-414,
// spec/SPEC-KAN-414-clarify-question.md).
type ClarifyMode string

const (
	// ClarifyRephrased is a model rephrasing of the question (practice only).
	ClarifyRephrased ClarifyMode = "rephrased"
	// ClarifyApproved is the explanation the recruiter approved for the question (recruitment only).
	ClarifyApproved ClarifyMode = "approved"
	// ClarifyOriginal is the question again, word for word: there is nothing to add, or nothing could be made.
	ClarifyOriginal ClarifyMode = "original"
)

// ClarifyReason says why a clarification is the original question again. It is logged and used to pick the
// spoken line, never sent to the client.
type ClarifyReason string

const (
	ClarifyNoReason         ClarifyReason = ""
	ClarifyNoText           ClarifyReason = "no_text"
	ClarifyCapReached       ClarifyReason = "cap_reached"
	ClarifyModelUnavailable ClarifyReason = "model_unavailable"
	// ClarifyOffTopic is a voice ask that is not about the question (KAN-419): an early answer, small talk or a
	// request for the answer. The interviewer finishes the question instead.
	ClarifyOffTopic ClarifyReason = "off_topic"
)

// Clarification is what the interviewer says when the Candidate asks for the question to be explained. Text is
// the words alone: empty for ClarifyOriginal, where the words are the open question's own. Remaining is how
// many model rephrasings are still left for the open question in a practice session (nil when not applicable).
type Clarification struct {
	Mode      ClarifyMode
	Reason    ClarifyReason
	Text      string
	Remaining *int
}

var (
	rephrasedLeads = []string{
		"Sure, let me put it another way.",
		"Of course, here is another way to say it.",
		"No problem, let me say it differently.",
	}
	approvedLeads = []string{
		"Sure, let me explain what we are asking.",
		"Of course, here is a bit more about the question.",
		"No problem, let me explain it.",
	}
	replayedCapLead         = "I do not have another way to put it, so here is that explanation again."
	replayedUnavailableLead = "Sorry, I could not put it another way just now. Here is the last explanation again."
	unavailableLead         = "Sorry, I could not put it another way just now. Here is the question again."
	noTextLead              = "I do not have more to add on this one, so here is the question again."
	offTopicLead            = "Let me finish the question first."
)

// ClarifyLead is the fixed line before the n-th clarification of a stream (from 0). The lines of a mode
// rotate like the repeat lines; the fallback and replay lines are single so a replayed explanation is never
// introduced as a new way to say it.
func ClarifyLead(c Clarification, n int) string {
	switch c.Mode {
	case ClarifyRephrased:
		if c.Reason == ClarifyCapReached {
			return replayedCapLead
		}
		if c.Reason == ClarifyModelUnavailable {
			return replayedUnavailableLead
		}
		return rephrasedLeads[n%len(rephrasedLeads)]
	case ClarifyApproved:
		return approvedLeads[n%len(approvedLeads)]
	}
	switch c.Reason {
	case ClarifyModelUnavailable:
		return unavailableLead
	case ClarifyOffTopic:
		return offTopicLead
	}
	return noTextLead
}

// Spoken is the whole line: the lead, then the words (the open question's text for the original).
func (c Clarification) Spoken(question string, n int) string {
	words := c.Text
	if c.Mode == ClarifyOriginal {
		words = question
	}
	return ClarifyLead(c, n) + " " + words
}

// Limits of a model rephrasing and of the approved explanation.
const (
	MaxRephraseWords      = 60
	MaxClarificationRunes = 600
	copyRunWords          = 4
	// MaxClarifyAskRunes bounds the Candidate's own words sent with a voice clarify (KAN-419).
	MaxClarifyAskRunes = 300
)

// ErrInvalidRephrase marks a model reply the guards refuse. The errors name the rule, never the content.
var ErrInvalidRephrase = errors.New("invalid rephrasing")

// ValidateRephrase cleans a model rephrasing and applies the guards that keep a clarification from becoming a
// hint: not empty, short, not the question itself, and no run of four or more words copied from the guard
// material (the reference answer, the probes, the red flags) unless the question already contains that run.
// The guard material is held by the server for this check only; it is never sent to the model.
func ValidateRephrase(question, text string, guard []string) (string, error) {
	cleaned := strings.Join(strings.Fields(text), " ")
	if cleaned == "" {
		return "", invalidRephrase("empty")
	}
	words := rephraseWords(cleaned)
	if len(words) > MaxRephraseWords {
		return "", invalidRephrase("too long")
	}
	if strings.Join(words, " ") == strings.Join(rephraseWords(question), " ") {
		return "", invalidRephrase("the same as the question")
	}
	allowed := runs(rephraseWords(question))
	banned := map[string]struct{}{}
	for _, material := range guard {
		for run := range runs(rephraseWords(material)) {
			banned[run] = struct{}{}
		}
	}
	for run := range runs(words) {
		if _, copied := banned[run]; !copied {
			continue
		}
		if _, inQuestion := allowed[run]; !inQuestion {
			return "", invalidRephrase("copies the answer material")
		}
	}
	return cleaned, nil
}

func invalidRephrase(rule string) error { return fmt.Errorf("%w: %s", ErrInvalidRephrase, rule) }

func rephraseWords(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
}

// runs is every run of copyRunWords consecutive words.
func runs(words []string) map[string]struct{} {
	out := map[string]struct{}{}
	for i := 0; i+copyRunWords <= len(words); i++ {
		out[strings.Join(words[i:i+copyRunWords], " ")] = struct{}{}
	}
	return out
}

// ClarifyRephraseAllowed reports whether one more model rephrasing may be made: onQuestion and inSession are
// the rephrasings already made for the open question and in the whole session, against the two Admin caps. A cap
// of 0 switches model rephrasing off.
func ClarifyRephraseAllowed(onQuestion, inSession int, perQuestion, perSession int32) bool {
	return int32(onQuestion) < perQuestion && int32(inSession) < perSession
}

// ClarifyRemaining reports how many more model rephrasings may be made for the open question under both caps.
func ClarifyRemaining(onQuestion, inSession int, perQuestion, perSession int32) int {
	rem := int(perQuestion) - onQuestion
	if sessionRem := int(perSession) - inSession; sessionRem < rem {
		rem = sessionRem
	}
	if rem < 0 {
		return 0
	}
	return rem
}

// ClarifyInput is what a rephrasing needs. Guard is the server's own check material (the reference answer, the
// probes and the red flags of the question): it is read by ValidateRephrase and never sent to the model.
type ClarifyInput struct {
	Question  string
	Kind      TurnKind
	RoleTitle string
	// Earlier are the rephrasings already made of this question, oldest first, so the next one differs.
	Earlier []string
	Guard   []string
	// Ask is what the Candidate said when they interrupted by voice (KAN-419); empty for a button press.
	Ask string
}

// Rephrase is a model's answer to a clarify: the words to say, or OffTopic when the Candidate's ask is not about
// the question (KAN-419).
type Rephrase struct {
	Text     string
	OffTopic bool
}

// ClarifyContext is what the service reads about the open question to decide and make a clarification. Approved
// is the recruiter's explanation of a core question (recruitment only); Earlier and InSession count the model
// rephrasings of this question and of the whole session.
type ClarifyContext struct {
	Type      Type
	RoleTitle string
	Approved  string
	Guard     []string
	Earlier   []string
	InSession int
}
