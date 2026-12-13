package domain

import "slices"

// The closing lines (KAN-415) are what the interviewer says when a session ends after an answer: one fixed
// English pool per end reason, no model call. They are spoken on a turn that is never stored or graded, and
// they stay neutral: no praise, no score, no word about a report, an outcome or a hiring decision. A session
// the Candidate left or that was abandoned has no pool: nobody waits for a farewell.
var closingPools = map[EndReason][]string{
	EndCompleted: {
		"That was my last question. Thank you for your time today.",
		"That brings us to the end. Thank you for talking with me.",
		"That's everything I wanted to ask. Thank you for your time.",
		"We've covered all the questions. It was nice talking with you.",
	},
	EndTimedOut: {
		"We've run out of time, so we'll stop here. Thank you for your time.",
		"That's all the time we have. Thank you for talking with me.",
		"Our time is up, so let's end here. Thank you for joining me.",
		"We're out of time for today. Thank you for your answers.",
	},
	EndStoppedEarly: {
		"Thank you for your time today. I have what I need, so we'll wrap up here.",
		"That's all I need for now. Thank you for talking with me.",
		"I think we've covered enough, so we'll end here. Thank you for your time.",
		"Thank you for joining me today. We'll wrap up here.",
	},
}

// ClosingPool returns a copy of the closing lines of an end reason; nil when that ending has no closing.
func ClosingPool(reason EndReason) []string {
	return slices.Clone(closingPools[reason])
}

// PickClosing chooses the closing line of an end reason, or "" when that ending has none. intn returns a
// number in [0, n). A closing is spoken once per session, so there is no previous line to avoid.
func PickClosing(reason EndReason, intn func(n int) int) string {
	pool := closingPools[reason]
	if len(pool) == 0 {
		return ""
	}
	return pool[intn(len(pool))]
}
