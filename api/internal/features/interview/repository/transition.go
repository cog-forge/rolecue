package repository

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
)

// topicChanged tells whether the core question just frozen at position number is on a different (or unknown)
// topic than the core question before it (KAN-415). The first core question has nothing to compare with.
func topicChanged(ctx context.Context, q *Queries, interviewID uuid.UUID, number int32) (bool, error) {
	if number < 2 {
		return false, nil
	}
	rows, err := q.ListTopicKeys(ctx, ListTopicKeysParams{InterviewID: interviewID, PreviousPosition: number - 1, Position: number})
	if err != nil {
		return false, internal(err)
	}
	return topicChangedBetween(rows, number), nil
}

// topicChangedBetween compares the topic keys of positions number-1 and number among rows. A position with no
// row has an unknown topic.
func topicChangedBetween(rows []ListTopicKeysRow, number int32) bool {
	var prev, next *uuid.UUID
	for _, row := range rows {
		key := row.BankTopicID
		if row.Practice {
			key = row.RoadmapItemID
		}
		switch row.Position {
		case number - 1:
			prev = key
		case number:
			next = key
		}
	}
	return domain.TopicChanged(prev, next)
}
