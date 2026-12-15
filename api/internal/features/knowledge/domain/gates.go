package domain

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Fixed lines, spoken whenever the interviewer must not or cannot answer (spec: Gates and fixed lines).
const (
	FixedRecruitment = "I don't have that information. Please contact the recruiter, who can help."
	FixedPractice    = "I can't speak to results, pay or dates in a practice interview. In a real one, ask the recruiter."
)

// Reply limits of anything the interviewer says from a model.
const (
	MaxReplyChars     = 400
	MaxReplySentences = 3
)

// Reply is what the answer model returned, parsed.
type Reply struct {
	Answerable bool
	Answer     string
	Citations  []uuid.UUID
}

// redirectPatterns catch questions about the Candidate's own outcome, an offer, pay, or their own dates and
// next steps. Such a question always gets the fixed line, whatever a document says. A team's schedule or what a
// team offers its engineers is allowed. Task 10's evaluation set extends these lists.
var redirectPatterns = []*regexp.Regexp{
	regexp.MustCompile(`\b(did|have) i (pass|passed|fail|failed|get it|make it|do well|done well)\b`),
	regexp.MustCompile(`\bhow (did|have) i (do|done|perform|performed)\b`),
	regexp.MustCompile(`\bam i (hired|in|through|selected|shortlisted|moving on|your top|a good fit|the right|a strong)\b`),
	regexp.MustCompile(`\b(i'm|i am) (moving|going) (on|forward|through)\b`),
	regexp.MustCompile(`\b(an|any|the|my|a job) offers?\b|\boffer letter\b`),
	regexp.MustCompile(`\b(salary|salaries|pay|paid|payment|compensation|wage|wages|bonus|bonuses|equity|stock options?|benefits package)\b`),
	regexp.MustCompile(`\bhow much (do|does|will|would|can) (you|they|i|the company|the role)\b`),
	regexp.MustCompile(`\bwhen (do|will|would|can|could|should) i (start|begin|hear|know|get|receive)\b`),
	regexp.MustCompile(`\bwhen (do|will|would|can|could|should) i join( the (team|company)| you)?\s*[?.!]?\s*$`),
	regexp.MustCompile(`\b(can|could|may) i (start|begin|join)\b`),
	regexp.MustCompile(`\bhired\b`),
	regexp.MustCompile(`\bstart(ing)? date\b`),
	regexp.MustCompile(`\bnext (steps?|round|rounds|stage|interview)\b`),
	regexp.MustCompile(`\bhear back\b|\bget back to me\b`),
	regexp.MustCompile(`\b(my|the) (result|results|score|scores|outcome|evaluation|feedback|decision)\b`),
}

// Redirects reports whether a question must get the fixed line without retrieval or a model call.
func Redirects(question string) bool {
	q := normaliseApostrophes(strings.ToLower(question))
	for _, p := range redirectPatterns {
		if p.MatchString(q) {
			return true
		}
	}
	return false
}

// commitmentPatterns catch what a reply must never say: pay or money, a start date, an offer, a result.
var commitmentPatterns = []*regexp.Regexp{
	regexp.MustCompile(`[$€£¥₫]\s?\d|\d\s?(usd|vnd|dollars?|million|triệu|k\b)`),
	regexp.MustCompile(`\b(salary|salaries|pay|paid|compensation|wage|wages|bonus|bonuses|equity|stock options?)\b`),
	regexp.MustCompile(`\byou(\s|')?(can|will|could|would|ll|are going to|should) (start|begin) (on|next|in|by|from|this|tomorrow|soon|right away|immediately)\b`),
	regexp.MustCompile(`\byou(\s|')?(will|ll|would|are going to) (get|receive) (an?|the|your) (offer|job|position|role|contract)\b`),
	regexp.MustCompile(`\byou(\s|')?(will|ll|would|are going to) be (offered|hired|selected|invited|accepted)\b`),
	regexp.MustCompile(`\byou(\s|')?(will|ll|would|are going to) hear (back|from)\b`),
	regexp.MustCompile(`\byou (passed|failed|got the job|are hired|have been (selected|hired|chosen)|did (great|well|very well))\b`),
	regexp.MustCompile(`\b(job )?offer (letter|you)\b|\boffer you\b`),
}

// CommitmentFree reports whether a reply makes no commitment and names no pay. Plain numbers ("6 engineers")
// and a team's weekly rhythm ("retro on Fridays") are fine.
func CommitmentFree(reply string) bool {
	r := normaliseApostrophes(strings.ToLower(reply))
	for _, p := range commitmentPatterns {
		if p.MatchString(r) {
			return false
		}
	}
	return true
}

var sentenceEnd = regexp.MustCompile(`[.!?]+(\s|$)`)

// Short reports whether a reply is non-empty and within MaxReplySentences and MaxReplyChars.
func Short(reply string) bool {
	r := strings.TrimSpace(reply)
	if r == "" || utf8.RuneCountInString(r) > MaxReplyChars {
		return false
	}
	sentences := len(sentenceEnd.FindAllStringIndex(r, -1))
	if !strings.ContainsAny(r[len(r)-1:], ".!?") {
		sentences++ // a last sentence without a full stop still counts
	}
	return sentences <= MaxReplySentences
}

// Grounded reports whether a model reply may be spoken in recruitment: it claims an answer, cites only passages
// it was given, stays short, and makes no commitment.
func Grounded(r Reply, given map[uuid.UUID]bool) bool {
	if !r.Answerable || len(r.Citations) == 0 || !Short(r.Answer) || !CommitmentFree(r.Answer) {
		return false
	}
	for _, id := range r.Citations {
		if !given[id] {
			return false
		}
	}
	return true
}

// MaxQuestionChars bounds a Candidate's reverse question (and the Recruiter's test question).
const MaxQuestionChars = 500

// QuestionValid reports whether a question has 1 to MaxQuestionChars characters after trimming.
func QuestionValid(q string) bool {
	n := utf8.RuneCountInString(strings.TrimSpace(q))
	return n >= 1 && n <= MaxQuestionChars
}

func normaliseApostrophes(s string) string {
	return strings.NewReplacer("’", "'", "‘", "'").Replace(s)
}
