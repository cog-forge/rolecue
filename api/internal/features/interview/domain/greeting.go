package domain

import (
	"fmt"
	"strings"
)

// GreetingContext is what the interviewer says about itself and the session before the first question:
// the avatar's name, the role profile or job posting title and, for recruitment, the company. Any of them
// may be empty; the greeting then leaves that part out.
type GreetingContext struct {
	InterviewerName string
	RoleTitle       string
	CompanyName     string
}

// greetingFieldMax bounds each spoken field, so a long title cannot turn the greeting into a speech.
const greetingFieldMax = 80

// GreetingText is the interviewer's opening line before the first core question. The interview is
// conducted in English, so the line is a fixed English template: it introduces the interviewer, says what
// the session is and how many questions it has, and asks the Candidate to say when they are ready. It is
// never stored and never scored.
func GreetingText(t Type, questionCount int32, g GreetingContext) string {
	name, title, company := greetingField(headOf(g.InterviewerName)), greetingField(headOf(g.RoleTitle)), greetingField(g.CompanyName)
	count := fmt.Sprintf("%d questions", questionCount)
	if questionCount == 1 {
		count = "one question"
	}
	var b strings.Builder
	b.WriteString("Hi, ")
	if name != "" {
		b.WriteString("I'm " + name + ", and ")
	}
	if t == TypeRecruitment {
		b.WriteString("I'll be interviewing you today")
		if title != "" {
			b.WriteString(" for the " + title + " position")
		}
		if company != "" {
			b.WriteString(" at " + company)
		}
		b.WriteString(". We'll go through " + count + ". Take your time with each answer.")
	} else {
		b.WriteString("I'll be your interviewer today. This is a practice interview")
		if title != "" {
			b.WriteString(" for the " + title + " role")
		}
		b.WriteString(", with " + count + ". Take your time and answer as you would in a real interview.")
	}
	b.WriteString(" Whenever you're ready, let me know and we'll begin.")
	return b.String()
}

// headOf keeps what comes before the first middle dot. Avatar names read "Đức · Technical interviewer" and
// posting titles "DevOps Engineer · Cloud Platform": the interviewer says its name and the role, not the
// descriptor after the dot.
func headOf(value string) string {
	head, _, _ := strings.Cut(value, "·")
	return head
}

// greetingField collapses whitespace and bounds the field to greetingFieldMax runes.
func greetingField(value string) string {
	value = strings.Join(strings.Fields(value), " ")
	if runes := []rune(value); len(runes) > greetingFieldMax {
		value = strings.TrimSpace(string(runes[:greetingFieldMax]))
	}
	return value
}
