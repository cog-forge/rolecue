package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/google/uuid"
)

// The "same meaning" check of a bulk save needs one answer per question: which existing question, if any, it
// repeats. Asking the full classification prompt for that (taxonomy tree, type, difficulty with reason, tags) made
// the model write a long answer for every question and the preview discard most of it. This prompt asks for the
// matches only, so the reply is short, and the batch is split into groups that run at the same time.
const (
	duplicateChunkSize   = 13
	duplicateParallelism = 4
	duplicateCallTimeout = 15 * time.Second
	// duplicateReferenceLimit is how many existing questions one call reads.
	duplicateReferenceLimit = 30
)

const bankDuplicateSystemPrompt = `You check interview questions for duplicates of questions that already exist in a recruiter's Question Bank.

For each candidate question, decide whether an existing question tests the SAME core concept from the SAME angle, even if worded differently.
- Two questions on the same topic with a DIFFERENT angle (for example a theory question and a debugging question) are NOT duplicates.
- Same concept and same angle: report it with "semantic_score" between 0.90 and 0.99.
- Close overlap with a similar angle: report it with "semantic_score" between 0.78 and 0.89.
- Otherwise do not report the candidate at all.

Return ONLY valid JSON, no markdown and no prose, and list ONLY candidates that have a match (an empty list when none do):
{"matches":[{"core_question_id":"uuid","semantic_match_id":"uuid of the existing question","semantic_score":0.0,"semantic_reason":"one short sentence"}]}`

// CheckDuplicates finds, for each candidate, the existing question it repeats in meaning. The result holds an entry
// only for candidates that have a match. A group that fails or times out is skipped, so the check degrades to "not
// checked" for those candidates instead of failing the save.
func (c *BankClassifier) CheckDuplicates(
	ctx context.Context,
	candidates []BankClassifyCandidate,
	existing []domain.ExistingSummary,
) (map[uuid.UUID]BankClassifyResult, error) {
	out := make(map[uuid.UUID]BankClassifyResult)
	if len(candidates) == 0 || len(existing) == 0 {
		return out, nil
	}
	var (
		mu  sync.Mutex
		wg  sync.WaitGroup
		sem = make(chan struct{}, duplicateParallelism)
	)
	for start := 0; start < len(candidates); start += duplicateChunkSize {
		end := min(start+duplicateChunkSize, len(candidates))
		chunk := candidates[start:end]
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			res, err := c.duplicateChunk(ctx, chunk, existing)
			if err != nil {
				return
			}
			mu.Lock()
			for k, v := range res {
				out[k] = v
			}
			mu.Unlock()
		}()
	}
	wg.Wait()
	return out, nil
}

func (c *BankClassifier) duplicateChunk(ctx context.Context, candidates []BankClassifyCandidate, existing []domain.ExistingSummary) (map[uuid.UUID]BankClassifyResult, error) {
	callCtx, cancel := context.WithTimeout(ctx, duplicateCallTimeout)
	defer cancel()

	var b strings.Builder
	b.WriteString("Existing Question Bank items (id | content):\n")
	for i := 0; i < len(existing) && i < duplicateReferenceLimit; i++ {
		fmt.Fprintf(&b, "- %s | %s\n", existing[i].ID.String(), strings.TrimSpace(existing[i].Content))
	}
	b.WriteString("\nCandidate questions to check:\n")
	for i, cand := range candidates {
		fmt.Fprintf(&b, "%d. [%s] %s\n", i+1, cand.CoreQuestionID.String(), strings.TrimSpace(cand.Content))
	}
	return Run(callCtx, c.adapter.route, func(ctx context.Context, m model.BaseChatModel) (map[uuid.UUID]BankClassifyResult, error) {
		reply, err := m.Generate(ctx, []*schema.Message{
			schema.SystemMessage(bankDuplicateSystemPrompt),
			schema.UserMessage(b.String()),
		})
		if err != nil {
			return nil, err
		}
		if reply == nil || strings.TrimSpace(reply.Content) == "" {
			return nil, fmt.Errorf("empty duplicate check response")
		}
		return parseDuplicateJSON(reply.Content, candidates, existing)
	})
}

// parseDuplicateJSON reads the matches. It keeps only a candidate of this call matched to an existing question that
// was offered, with a score inside the 0.78 to 0.99 range the prompt allows.
func parseDuplicateJSON(raw string, candidates []BankClassifyCandidate, existing []domain.ExistingSummary) (map[uuid.UUID]BankClassifyResult, error) {
	cleaned := strings.TrimSpace(raw)
	if strings.HasPrefix(cleaned, "```") {
		if idx := strings.Index(cleaned, "\n"); idx >= 0 {
			cleaned = cleaned[idx+1:]
		}
		cleaned = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(cleaned), "```"))
	}
	if start := strings.Index(cleaned, "{"); start >= 0 {
		if end := strings.LastIndex(cleaned, "}"); end > start {
			cleaned = cleaned[start : end+1]
		}
	}
	var parsed struct {
		Matches []struct {
			CoreQuestionID  string  `json:"core_question_id"`
			SemanticMatchID string  `json:"semantic_match_id"`
			SemanticScore   float64 `json:"semantic_score"`
			SemanticReason  string  `json:"semantic_reason"`
		} `json:"matches"`
	}
	if err := json.Unmarshal([]byte(cleaned), &parsed); err != nil {
		return nil, fmt.Errorf("invalid duplicate check JSON: %w", err)
	}
	asked := make(map[uuid.UUID]struct{}, len(candidates))
	for _, c := range candidates {
		asked[c.CoreQuestionID] = struct{}{}
	}
	offered := make(map[uuid.UUID]struct{}, len(existing))
	for _, e := range existing {
		offered[e.ID] = struct{}{}
	}
	out := make(map[uuid.UUID]BankClassifyResult, len(parsed.Matches))
	for _, m := range parsed.Matches {
		cid, err := uuid.Parse(strings.TrimSpace(m.CoreQuestionID))
		if err != nil {
			continue
		}
		if _, ok := asked[cid]; !ok {
			continue
		}
		mid, err := uuid.Parse(strings.TrimSpace(m.SemanticMatchID))
		if err != nil {
			continue
		}
		if _, ok := offered[mid]; !ok || m.SemanticScore < 0.78 || m.SemanticScore > 0.99 {
			continue
		}
		out[cid] = BankClassifyResult{
			CoreQuestionID:  cid,
			SemanticMatchID: &mid,
			SemanticScore:   m.SemanticScore,
			SemanticReason:  strings.TrimSpace(m.SemanticReason),
		}
	}
	return out, nil
}
