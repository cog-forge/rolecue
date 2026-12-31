package service

import (
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func invalid(message string) error { return apperror.New(apperror.CodeValidation, message) }

// refuse is a VALIDATION_ERROR that names the request field, so the editor shows it under that field.
func refuse(message, field, reason string) error {
	return apperror.Invalid(message, apperror.Field(field, reason))
}

// Low on purpose: generated questions pass here too. It only refuses a dot or a number.
const minQuestionRunes = 2

// normalizeContent validates a question written by a Recruiter.
func normalizeContent(content string) (string, error) {
	content = strings.TrimSpace(content)
	if !utf8.ValidString(content) {
		return "", refuse("content must be valid UTF-8", "content", apperror.ReasonInvalid)
	}
	// PostgreSQL text cannot store NUL; reject it here instead of failing later with a 500.
	if strings.ContainsRune(content, 0) {
		return "", refuse("content must not contain null characters", "content", apperror.ReasonInvalid)
	}
	if n := utf8.RuneCountInString(content); n < 1 || n > domain.MaxQuestionRunes {
		issue := apperror.TooLong("content", domain.MaxQuestionRunes)
		if n < 1 {
			issue = apperror.Field("content", apperror.ReasonRequired)
		}
		return "", apperror.New(apperror.CodeQuestionContentLength, "content must contain 1 to 1000 characters").WithFields(issue)
	}
	if !textsafe.Meaningful(content, minQuestionRunes) {
		return "", refuse("content must be a question", "content", apperror.ReasonTooShort)
	}
	return content, nil
}

// A model answer is what the grader compares with; "x" gives it nothing.
const minExpectedAnswerRunes = 10

// normalizeExpectedAnswer validates and cleans a model-written expected answer. Out-of-bounds text is an
// error; text that looks like a prompt injection is not stored (cleared: false, answer nil) so the question
// stays flagged as needing grading configuration instead of carrying text that will later be read by the
// grader.
func normalizeExpectedAnswer(raw string) (answer *string, err error) {
	if !utf8.ValidString(raw) {
		return nil, invalid("expected answer must be valid UTF-8")
	}
	if strings.ContainsRune(raw, 0) {
		return nil, invalid("expected answer must not contain null characters")
	}
	text := textsafe.SanitizeOutput(raw)
	n := utf8.RuneCountInString(text)
	if n < 1 {
		return nil, invalid("expected answer is empty")
	}
	if textsafe.LooksLikeInjection(text) {
		return nil, nil
	}
	return &text, nil
}

func normalizeQuestionPatch(p domain.QuestionPatch) (domain.QuestionPatch, error) {
	if p.Content == nil && p.Difficulty == nil && !p.SetRubric && !p.SetExpectedAnswer {
		return p, invalid("at least one field is required")
	}
	var err error
	if p.Difficulty != nil {
		step, ok := domain.ParseDifficulty(*p.Difficulty)
		if !ok {
			return p, refuse("difficulty must be easy, medium or hard", "difficulty", apperror.ReasonInvalid)
		}
		p.Difficulty = &step
	}
	if p.Content != nil {
		text, e := normalizeContent(*p.Content)
		if e != nil {
			return p, e
		}
		p.Content = &text
	}
	if p.SetExpectedAnswer && p.ExpectedAnswer != nil && !textsafe.Meaningful(*p.ExpectedAnswer, minExpectedAnswerRunes) {
		return p, refuse("expected answer must say what a good answer contains", "expected_answer", apperror.ReasonTooShort)
	}
	if p.SetExpectedAnswer && p.ExpectedAnswer != nil {
		p.ExpectedAnswer, err = normalizeExpectedAnswer(*p.ExpectedAnswer)
		if err != nil {
			return p, err
		}
		if p.ExpectedAnswer == nil {
			return p, refuse("expected answer contains unsafe instructions", "expected_answer", apperror.ReasonUnsafe)
		}
	}
	if p.PreviousRevision != "" && len(p.PreviousRevision) != 64 {
		return p, invalid("invalid previous revision")
	}
	return p, nil
}

// validateCandidate turns an untrusted model proposal into the questions to store: at least size
// distinct valid questions, of which the first size are kept. In grading mode every question also needs a
// rubric id taken from the allowed set (or none) and an expected answer within bounds. Every failure is an
// invalid-output error, which the retry loop is allowed to retry.
func validateCandidate(in domain.GenerationInput, c domain.GenerationCandidate, size int) ([]domain.GeneratedQuestion, error) {
	if c.Questions == nil {
		return nil, badBankOutput("question generation returned no questions", errors.New("questions array is missing"))
	}
	out, err := usableQuestions(in, c.Questions)
	if err != nil {
		return nil, err
	}
	if len(out) < size {
		return nil, badBankOutput("question generation returned too few distinct questions",
			fmt.Errorf("%d distinct questions, %d required", len(out), size))
	}
	// Extra distinct questions are harmless; keep exactly size so the bank matches the config.
	if len(in.Topics) > 0 {
		return trimKeepingTopics(out, size, in.MinPerTopicOrDefault()), nil
	}
	return out[:size], nil
}

// badBankOutput is an invalid-output error. The cause names the rule and counts only; question text is never
// placed in an error.
func badBankOutput(msg string, cause error) error {
	return apperror.Wrap(apperror.CodeInvalidQuestionGenerationOutput, msg, cause)
}

// usableQuestions returns the distinct valid questions of a proposal, in order, and the first rule another
// question of it broke (nil when none did). The caller decides whether a broken question fails the proposal.
func usableQuestions(in domain.GenerationInput, proposed []domain.GeneratedQuestion) ([]domain.GeneratedQuestion, error) {
	var firstBad error
	skip := func(msg string, cause error) {
		if firstBad == nil {
			firstBad = badBankOutput(msg, cause)
		}
	}
	allowed := make(map[uuid.UUID]struct{}, len(in.Rubrics))
	for _, rubric := range in.Rubrics {
		allowed[rubric.ID] = struct{}{}
	}
	topics := make(map[uuid.UUID]struct{}, len(in.Topics))
	for _, topic := range in.Topics {
		topics[topic.ID] = struct{}{}
	}
	// Exact duplicates (canonicalized) and near duplicates (shared questiontext package) of an
	// existing question or of an earlier kept one are dropped; the first one wins.
	threshold := duplicateThreshold(in)
	seen := make(map[string]struct{}, len(proposed)+len(in.Existing))
	kept := make([]map[string]struct{}, 0, len(proposed)+len(in.Existing))
	for _, existing := range in.Existing {
		seen[questiontext.NormalizedHash(existing)] = struct{}{}
		kept = append(kept, questiontext.Tokens(existing))
	}
	isNear := func(tokens map[string]struct{}) bool {
		for _, other := range kept {
			if ok, _ := questiontext.NearDuplicate(tokens, other, threshold); ok {
				return true
			}
		}
		return false
	}
	out := make([]domain.GeneratedQuestion, 0, len(proposed))
	for index, raw := range proposed {
		q, err := normalizeContent(raw.Content)
		if err != nil {
			skip("question generation returned an unusable question", fmt.Errorf("question %d: %w", index+1, err))
			continue
		}
		key := questiontext.NormalizedHash(q)
		if _, dup := seen[key]; dup {
			continue
		}
		tokens := questiontext.Tokens(q)
		if isNear(tokens) {
			continue
		}
		item := domain.GeneratedQuestion{Content: q, Difficulty: domain.DifficultyOrMedium(raw.Difficulty)}
		if len(topics) > 0 {
			// Every question of a Roadmap bank names exactly one of the topics the backend allowed.
			if raw.TopicID == nil {
				skip("question generation did not map a question to a topic", fmt.Errorf("question %d: topic id is missing", index+1))
				continue
			}
			if _, ok := topics[*raw.TopicID]; !ok {
				skip("question generation chose a topic that is not allowed", fmt.Errorf("question %d: topic id not in the allowed set", index+1))
				continue
			}
			id := *raw.TopicID
			item.TopicID = &id
		}
		if in.Grading {
			if raw.RubricID != nil {
				if _, ok := allowed[*raw.RubricID]; !ok {
					skip("question generation chose a rubric that is not allowed", fmt.Errorf("question %d: rubric id not in the allowed set", index+1))
					continue
				}
				id := *raw.RubricID
				item.RubricID = &id
			}
			if raw.ExpectedAnswer != nil {
				item.ExpectedAnswer, err = normalizeExpectedAnswer(*raw.ExpectedAnswer)
				if err != nil {
					skip("question generation returned an unusable expected answer", fmt.Errorf("question %d: %w", index+1, err))
					continue
				}
			}
		}
		seen[key] = struct{}{}
		kept = append(kept, tokens)
		out = append(out, item)
	}
	return out, firstBad
}

// trimKeepingTopics keeps size of the questions without starving a topic: the first MinQuestionsPerTopic
// questions of each topic rank first, the rest follow in the order the model wrote them, and the kept ones
// stay in their original order. A model that front-loads one topic therefore cannot push another below the
// distribution rule just because the proposal was longer than the bank.
func trimKeepingTopics(questions []domain.GeneratedQuestion, size, minPerTopic int) []domain.GeneratedQuestion {
	if len(questions) <= size {
		return questions
	}
	taken := make(map[uuid.UUID]int)
	priority, rest := make([]int, 0, size), make([]int, 0, len(questions))
	for i, question := range questions {
		if question.TopicID != nil && taken[*question.TopicID] < minPerTopic {
			taken[*question.TopicID]++
			priority = append(priority, i)
			continue
		}
		rest = append(rest, i)
	}
	keep := make(map[int]bool, size)
	for _, i := range append(priority, rest...) {
		if len(keep) == size {
			break
		}
		keep[i] = true
	}
	out := make([]domain.GeneratedQuestion, 0, size)
	for i, question := range questions {
		if keep[i] {
			out = append(out, question)
		}
	}
	return out
}

// ValidateBank checks a complete proposal against the distribution rule of a Roadmap bank: every topic has at
// least MinQuestionsPerTopic distinct questions. It is separate from validateCandidate because a batch of a
// larger bank is validated before the others are written. A bank without topics has no such rule.
func ValidateBank(in domain.GenerationInput, questions []domain.GeneratedQuestion) error {
	if len(in.Topics) == 0 {
		return nil
	}
	counts := domain.CountByTopic(questions)
	minimum := in.MinPerTopicOrDefault()
	for index, topic := range in.Topics {
		if counts[topic.ID] < minimum {
			return apperror.Wrap(apperror.CodeInvalidQuestionGenerationOutput, "question generation did not cover every topic",
				fmt.Errorf("topic %d has %d distinct questions, at least %d required", index+1, counts[topic.ID], minimum))
		}
	}
	return nil
}

// AcceptTopicBatch returns the questions of one Roadmap batch that can join the ones already accepted: valid,
// distinct from them, and within each topic's quota. A batch with at least minimum of them is kept even when a
// topic is short, because the next batch owes the difference; below that it is invalid output, so the routed call
// falls back to the next provider.
func AcceptTopicBatch(in domain.GenerationInput, accepted, proposed []domain.GeneratedQuestion, quotas []domain.RoadmapTopic, minimum int) ([]domain.GeneratedQuestion, error) {
	// accepted passed the same checks before, so it comes back whole and first.
	usable, firstBad := usableQuestions(in, append(append([]domain.GeneratedQuestion{}, accepted...), proposed...))
	out, err := FitBatchToTopics(usable[len(accepted):], quotas, minimum)
	if err != nil && firstBad != nil {
		return nil, firstBad
	}
	return out, err
}

// FitBatchToTopics keeps at most each topic's quota of the questions, in the order the model wrote them, and
// refuses a batch that leaves fewer than minimum. Extra questions of a topic, and questions of a topic that was
// not asked for in this batch, are dropped.
func FitBatchToTopics(questions []domain.GeneratedQuestion, quotas []domain.RoadmapTopic, minimum int) ([]domain.GeneratedQuestion, error) {
	want := make(map[uuid.UUID]int, len(quotas))
	for _, topic := range quotas {
		want[topic.ID] = topic.Quota
	}
	taken := make(map[uuid.UUID]int, len(quotas))
	out := make([]domain.GeneratedQuestion, 0, len(questions))
	for _, question := range questions {
		if question.TopicID == nil || taken[*question.TopicID] >= want[*question.TopicID] {
			continue
		}
		taken[*question.TopicID]++
		out = append(out, question)
	}
	if len(out) >= minimum {
		return out, nil
	}
	for index, topic := range quotas {
		if taken[topic.ID] < topic.Quota {
			return nil, badBankOutput("question generation did not write the questions asked for a topic",
				fmt.Errorf("%d usable questions, at least %d required; topic %d of the batch has %d, %d asked for",
					len(out), minimum, index+1, taken[topic.ID], topic.Quota))
		}
	}
	return out, nil
}
