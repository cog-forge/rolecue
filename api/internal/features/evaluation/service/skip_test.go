package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
)

// A deliberate skip (KAN-410) counts 0 on every criterion of its question, without a grading call.

func skippedTurn(position, question int32, kind string) domain.TurnRecord {
	return domain.TurnRecord{Position: position, QuestionNumber: question, Kind: kind, Question: "Skipped one?", Skipped: true}
}

// skippedSecond is the worked example with its second question skipped.
func skippedSecond() *fakeInterviewRepository {
	repo := workedExampleRepository()
	repo.turns = append(answeredTurns()[:2], skippedTurn(3, 2, domain.TurnCore))
	return repo
}

func evaluate(t *testing.T, repo *fakeInterviewRepository, grader *fakeGrader) *domain.Evaluation {
	t.Helper()
	if err := newScoringForTest(t, repo, grader).Evaluate(context.Background(), scoringInterviewID); err != nil {
		t.Fatalf("Evaluate() error = %v", err)
	}
	if repo.saved == nil {
		t.Fatal("nothing saved")
	}
	return repo.saved
}

func TestEvaluateSkippedQuestionCountsZeroWithoutGrading(t *testing.T) {
	grader := pointsGrader(workedExamplePoints())
	saved := evaluate(t, skippedSecond(), grader)

	// Question 1 gives 80 and 60; the mean with the skipped 0 is 40 and 30; 60/40 gives 36.
	if saved.Overall == nil || !closeEnough(*saved.Overall, 36) || saved.Outcome != domain.RubricComplete {
		t.Fatalf("saved = %+v, want a complete overall of 36", saved)
	}
	if grader.calls() != 1 || len(saved.Questions) != 2 {
		t.Fatalf("calls = %d, questions = %+v", grader.calls(), saved.Questions)
	}
	for _, q := range saved.Questions {
		if q.Position != 2 {
			continue
		}
		if q.Total != 0 || len(q.Criteria) != 3 {
			t.Fatalf("skipped question = %+v", q)
		}
		for _, c := range q.Criteria {
			if c.Points != 0 || c.Evidence != "" {
				t.Fatalf("criterion = %+v", c)
			}
		}
	}
}

func TestEvaluateEverythingSkippedScoresZero(t *testing.T) {
	repo := workedExampleRepository()
	repo.turns = []domain.TurnRecord{skippedTurn(1, 1, domain.TurnCore), skippedTurn(2, 2, domain.TurnCore)}
	grader := pointsGrader(nil)
	saved := evaluate(t, repo, grader)
	if saved.Overall == nil || *saved.Overall != 0 || saved.Reason != domain.WithheldNone || grader.calls() != 0 {
		t.Fatalf("saved = %+v, calls = %d", saved, grader.calls())
	}
}

func TestEvaluateSkippedQuestionWithoutRubricStaysUnscored(t *testing.T) {
	repo := skippedSecond()
	repo.questions[1].RubricID, repo.questions[1].Criteria = nil, nil
	saved := evaluate(t, repo, pointsGrader(workedExamplePoints()))
	if saved.Overall == nil || !closeEnough(*saved.Overall, 72) || saved.Outcome != domain.RubricPartial || len(saved.Questions) != 1 {
		t.Fatalf("saved = %+v, want a partial overall of 72", saved)
	}
}

func TestEvaluateSkippedFollowUpKeepsTheCoreScore(t *testing.T) {
	repo := workedExampleRepository()
	repo.turns = answeredTurns()
	repo.turns[1] = skippedTurn(2, 1, domain.TurnFollowUp)
	grader := pointsGrader(workedExamplePoints())
	saved := evaluate(t, repo, grader)
	if saved.Overall == nil || !closeEnough(*saved.Overall, 62) {
		t.Fatalf("saved = %+v, want the worked example's 62", saved)
	}
	for _, in := range grader.inputs {
		if len(in.Turns) != 1 {
			t.Fatalf("input = %+v, want the core answer only", in)
		}
	}
}

func TestReportMarksASkippedQuestion(t *testing.T) {
	repo := evaluatedRepository(evaluatedRecord(completedRecruitmentRecord(), ptr(36.0), "complete", nil))
	repo.turns[2] = skippedTurn(3, 2, domain.TurnCore)
	report := reportFor(t, repo, scoringRecruiterID, recruiterRole)
	if !report.Questions[2].Skipped || report.Questions[2].Answer != nil || report.Questions[0].Skipped {
		t.Fatalf("questions = %+v", report.Questions)
	}
	if status := report.GradedQuestions[1].Status; status != domain.QuestionSkipped {
		t.Fatalf("status = %s", status)
	}
	if report.GradedQuestions[0].Status != domain.QuestionGraded || report.Scoring.GradedQuestions != 2 {
		t.Fatalf("graded = %+v", report.GradedQuestions)
	}
}

func TestReportSaysWhyTheOpenQuestionHasNoAnswer(t *testing.T) {
	open := &domain.UnansweredQuestion{QuestionNumber: 2, Question: "How do you cache reads?"}
	failed := *open
	failed.STTFailed = true
	for _, tc := range []struct {
		name      string
		open      *domain.UnansweredQuestion
		endReason string
		want      string
	}{
		{name: "recording failed", open: &failed, endReason: "timed_out", want: domain.UnansweredRecordingFailed},
		{name: "time ran out", open: open, endReason: "timed_out", want: domain.UnansweredTimedOut},
		{name: "left", open: open, endReason: "left", want: domain.UnansweredNotAnswered},
		{name: "nothing open", endReason: "completed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			record := completedRecruitmentRecord()
			record.EndReason = ptr(tc.endReason)
			repo := &fakeInterviewRepository{record: record, turns: answeredTurns()[:2], unanswered: tc.open}
			got := reportFor(t, repo, scoringRecruiterID, recruiterRole).UnansweredQuestion
			if tc.want == "" {
				if got != nil {
					t.Fatalf("unanswered = %+v", got)
				}
				return
			}
			if got == nil || got.Reason != tc.want || got.QuestionNumber != 2 || got.Question != open.Question {
				t.Fatalf("unanswered = %+v, want %s", got, tc.want)
			}
		})
	}
}

func TestEvaluateSkippedQuestionWithoutReferenceAnswerStaysUnscored(t *testing.T) {
	repo := workedExampleRepository()
	repo.questions[1].ExpectedAnswer = " "
	repo.turns = append(answeredTurns()[:2], skippedTurn(3, 2, domain.TurnCore))
	saved := evaluate(t, repo, pointsGrader(workedExamplePoints()))
	for _, q := range saved.Questions {
		if q.Position == 2 {
			t.Fatalf("question 2 = %+v, want it left out as when it is answered", q)
		}
	}
}
