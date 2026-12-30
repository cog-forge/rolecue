package repository

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func floatPtr(v float64) *float64 { return &v }

func TestComputeRoadmapTopicGapsMatchesRoadmapScoring(t *testing.T) {
	itemID := uuid.New()
	items := []RoadmapTopicItem{{ID: itemID, Title: "System Design"}}
	t0 := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)

	t.Run("single high score is in_progress not achieved", func(t *testing.T) {
		rows := []RoadmapTopicEvidenceRow{
			{
				ItemID:         itemID,
				CoreQuestionID: uuid.New(),
				InterviewID:    uuid.New(),
				Position:       1,
				CompletedAt:    t0,
				Delivered:      true,
				Answered:       true,
				QuestionScore:  floatPtr(95),
			},
		}
		gaps, err := ComputeRoadmapTopicGaps(items, rows, []uuid.UUID{itemID})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(gaps) != 1 {
			t.Fatalf("expected 1 gap, got %d", len(gaps))
		}
		if gaps[0].Status != "in_progress" {
			t.Errorf("expected in_progress for 1/5 questions, got %s", gaps[0].Status)
		}
		if gaps[0].QuestionCount != 1 || gaps[0].AvgScore == nil || *gaps[0].AvgScore != 95 {
			t.Errorf("unexpected count/score: %+v", gaps[0])
		}
		if !gaps[0].Priority {
			t.Errorf("expected priority=true")
		}
	})

	t.Run("skips count as 0 and deduplicates by core_question_id", func(t *testing.T) {
		q1, q2, q3, q4, q5 := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
		rows := []RoadmapTopicEvidenceRow{
			// q1 answered twice: older 90, newer 100 -> only 100 should count
			{ItemID: itemID, CoreQuestionID: q1, InterviewID: uuid.New(), Position: 1, CompletedAt: t0, Delivered: true, Answered: true, QuestionScore: floatPtr(90)},
			{ItemID: itemID, CoreQuestionID: q1, InterviewID: uuid.New(), Position: 1, CompletedAt: t0.Add(time.Hour), Delivered: true, Answered: true, QuestionScore: floatPtr(100)},
			// q2 skipped -> counts as 0
			{ItemID: itemID, CoreQuestionID: q2, InterviewID: uuid.New(), Position: 2, CompletedAt: t0.Add(2 * time.Hour), Delivered: true, Skipped: true},
			// q3, q4, q5 scored 100
			{ItemID: itemID, CoreQuestionID: q3, InterviewID: uuid.New(), Position: 3, CompletedAt: t0.Add(3 * time.Hour), Delivered: true, Answered: true, QuestionScore: floatPtr(100)},
			{ItemID: itemID, CoreQuestionID: q4, InterviewID: uuid.New(), Position: 4, CompletedAt: t0.Add(4 * time.Hour), Delivered: true, Answered: true, QuestionScore: floatPtr(100)},
			{ItemID: itemID, CoreQuestionID: q5, InterviewID: uuid.New(), Position: 5, CompletedAt: t0.Add(5 * time.Hour), Delivered: true, Answered: true, QuestionScore: floatPtr(100)},
		}
		// Mean of (100, 0, 100, 100, 100) = 80 -> achieved!
		gaps, err := ComputeRoadmapTopicGaps(items, rows, nil)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if gaps[0].QuestionCount != 5 {
			t.Errorf("expected 5 distinct questions, got %d", gaps[0].QuestionCount)
		}
		if gaps[0].AvgScore == nil || *gaps[0].AvgScore != 80 {
			t.Errorf("expected avg 80, got %v", gaps[0].AvgScore)
		}
		if gaps[0].Status != "achieved" {
			t.Errorf("expected achieved, got %s", gaps[0].Status)
		}
	})

	t.Run("repeated same core_question_id 5 times only counts as 1 distinct question", func(t *testing.T) {
		sameQ := uuid.New()
		var rows []RoadmapTopicEvidenceRow
		for i := 0; i < 5; i++ {
			rows = append(rows, RoadmapTopicEvidenceRow{
				ItemID:         itemID,
				CoreQuestionID: sameQ,
				InterviewID:    uuid.New(),
				Position:       1,
				CompletedAt:    t0.Add(time.Duration(i) * time.Hour),
				Delivered:      true,
				Answered:       true,
				QuestionScore:  floatPtr(95),
			})
		}
		gaps, err := ComputeRoadmapTopicGaps(items, rows, nil)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if gaps[0].QuestionCount != 1 || gaps[0].Status != "in_progress" {
			t.Errorf("expected 1 distinct question and in_progress, got count=%d status=%s", gaps[0].QuestionCount, gaps[0].Status)
		}
	})
}
