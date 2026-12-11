package domain

// MaxNudges is how often the interviewer speaks up over silence on one question.
const MaxNudges = 3

// nudgeLines are the fixed lines said over silence, one group per attempt: first reassurance, then the
// controls the Candidate has, then the microphone. Fixed English, no model call.
var nudgeLines = [MaxNudges][]string{
	{
		"Take your time. Start whenever you're ready.",
		"No rush. Begin when you've gathered your thoughts.",
		"It's fine to think it through. I'm listening.",
	},
	{
		"If you need more time to think, you can pause the timer.",
		"You can pause the timer, or ask me to repeat the question.",
	},
	{
		"I haven't heard anything yet. Could you check your microphone?",
		"I'm not picking up any sound. Check your mic, or type your answer.",
	},
}

// NudgeLine is the line of the attempt-th nudge (from 1); n rotates inside the group, so the same line is not
// said twice in a row.
func NudgeLine(attempt, n int) string {
	lines := nudgeLines[attempt-1]
	return lines[n%len(lines)]
}
