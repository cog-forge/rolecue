package repository

import (
	"context"
	"encoding/json"

	"github.com/cog-forge/rolecue/api/internal/features/reusablebank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/google/uuid"
)

// FindSimilarClassified returns, for each token set (same index), up to limit of the owner's own active questions
// that already have a topic, most similar first. It is the retrieval half of the personal classification
// suggestion: the recruiter's own past choices are the examples.
func (r *Repository) FindSimilarClassified(ctx context.Context, ownerID uuid.UUID, tokenSets [][]string, limit int) ([][]domain.Neighbour, error) {
	out := make([][]domain.Neighbour, len(tokenSets))
	if len(tokenSets) == 0 {
		return out, nil
	}
	payload := make([][]string, len(tokenSets))
	for i, tokens := range tokenSets {
		payload[i] = nonNilStrings(tokens)
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, persistenceError(err)
	}
	rows, err := r.queries.FindSimilarClassifiedBatch(ctx, FindSimilarClassifiedBatchParams{
		OwnerID: ownerID, Items: raw, NeighbourLimit: int32(limit),
	})
	if err != nil {
		return nil, persistenceError(err)
	}
	for _, row := range rows {
		i := int(row.Idx)
		if i < 0 || i >= len(out) || row.TopicID == nil {
			continue
		}
		out[i] = append(out[i], domain.Neighbour{
			ID: row.ID, Content: row.Content, TopicID: *row.TopicID, TopicName: row.TopicName, TopicPath: row.TopicPath,
			QuestionType: row.QuestionType, Difficulty: row.Difficulty, Tags: row.Tags, Tokens: row.SearchTokens,
			Similarity: questiontext.Similarity(questiontext.TokenSet(tokenSets[i]), questiontext.TokenSet(row.SearchTokens)),
		})
	}
	return out, nil
}
