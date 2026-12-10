package domain

// repeatLeads are the fixed lines the interviewer says before asking a question again. Fixed English, no
// model call, and in a fixed order so that the first repeat of a question is the same synthesis for
// everyone.
var repeatLeads = []string{
	"Of course, let me repeat that.",
	"Sure, here is the question again.",
	"No problem, I will say it once more.",
}

// RepeatLead is the line before the n-th repeat (from 0); the lines come round again.
func RepeatLead(n int) string {
	return repeatLeads[n%len(repeatLeads)]
}
