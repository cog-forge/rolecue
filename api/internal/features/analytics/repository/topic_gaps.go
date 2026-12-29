package repository

import (
	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	roadmapdomain "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/google/uuid"
	"time"
)

// RoadmapTopicItem is a single topic on a Role Profile's roadmap.
type RoadmapTopicItem struct {
	ID    uuid.UUID
	Title string
}

// RoadmapTopicEvidenceRow carries the stored facts of one linked practice core question
// for a roadmap topic so it can be classified and scored with roadmap/domain rules.
type RoadmapTopicEvidenceRow struct {
	ItemID          uuid.UUID
	CoreQuestionID  uuid.UUID
	InterviewID     uuid.UUID
	Position        int32
	CompletedAt     time.Time
	Delivered       bool
	Answered        bool
	Skipped         bool
	RecordingFailed bool
	QuestionScore   *float64
}

// ComputeRoadmapTopicGaps computes RoadmapTopicGap entries using the exact same
// ClassifyCore and ScoreTopic rules as the Learning Roadmap feature:
// WindowSize=5 distinct core questions, latest result per core_question_id ordered by
// interview completed_at, skipped/delivered-unanswered scored as 0, and achieved only
// when a full window averages >= AchievedThreshold.
func ComputeRoadmapTopicGaps(
	items []RoadmapTopicItem,
	rows []RoadmapTopicEvidenceRow,
	priorityIDs []uuid.UUID,
) ([]domain.RoadmapTopicGap, error) {
	prioritySet := make(map[uuid.UUID]bool, len(priorityIDs))
	for _, id := range priorityIDs {
		prioritySet[id] = true
	}

	evidenceByItem := make(map[uuid.UUID][]roadmapdomain.Evidence, len(items))
	for _, row := range rows {
		res := roadmapdomain.ClassifyCore(roadmapdomain.CoreFacts{
			Position:        row.Position,
			Delivered:       row.Delivered,
			Answered:        row.Answered,
			Skipped:         row.Skipped,
			RecordingFailed: row.RecordingFailed,
			QuestionScore:   row.QuestionScore,
		})
		if !res.Counted() {
			continue
		}
		evidenceByItem[row.ItemID] = append(evidenceByItem[row.ItemID], roadmapdomain.Evidence{
			CoreQuestionID: row.CoreQuestionID,
			InterviewID:    row.InterviewID,
			Position:       row.Position,
			Score:          *res.Score,
			EventTime:      row.CompletedAt.UTC(),
		})
	}

	gaps := make([]domain.RoadmapTopicGap, 0, len(items))
	for _, it := range items {
		ts, err := roadmapdomain.ScoreTopic(evidenceByItem[it.ID])
		if err != nil {
			return nil, err
		}
		gaps = append(gaps, domain.RoadmapTopicGap{
			ItemID:        it.ID,
			Title:         it.Title,
			Priority:      prioritySet[it.ID],
			Status:        string(ts.Status),
			AvgScore:      ts.Score,
			QuestionCount: int32(ts.EvidenceQuestionCount),
		})
	}
	return gaps, nil
}
