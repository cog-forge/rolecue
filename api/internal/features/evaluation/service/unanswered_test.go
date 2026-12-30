package service

import (
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
)

// threeQuestionsTwoAnswered is the worked example (overall 62 over its two answered questions) with a third
// question nothing answered.
func threeQuestionsTwoAnswered(record *domain.InterviewRecord, endReason string) *fakeInterviewRepository {
	repo := workedExampleRepository()
	record.QuestionCount = 3
	record.EndReason = ptr(endReason)
	repo.record, repo.questions = record, gradedQuestions(3)
	return repo
}

// Leaving or being stopped early must not score better than skipping the same questions; time running out and
// failures on our side must not count against the Candidate.
func TestEvaluateUnansweredQuestionsByEndReason(t *testing.T) {
	zeroed := 41.33 // metric means 46.67 and 33.33 weighted 60/40
	covered := 62.0
	for _, tc := range []struct {
		name            string
		record          *domain.InterviewRecord
		endReason       string
		delivered       bool
		recordingFailed bool
		overall         *float64
		outcome         domain.RubricOutcome
		reason          domain.RubricWithheldReason
		notAsked        bool
	}{
		{name: "recruitment left", record: completedRecruitmentRecord(), endReason: "left", overall: &zeroed, outcome: domain.RubricComplete, notAsked: true},
		{name: "left on a delivered question", record: completedRecruitmentRecord(), endReason: "left", delivered: true, overall: &zeroed, outcome: domain.RubricComplete},
		// Practice weighs every catalog metric, which this rubric does not cover, so only the zero itself shows.
		{name: "practice left", record: completedPracticeRecord(), endReason: "left", outcome: domain.RubricWithheld, reason: domain.WithheldMissingCoverage, notAsked: true},
		{name: "stopped early", record: completedRecruitmentRecord(), endReason: "stopped_early", overall: &zeroed, outcome: domain.RubricComplete, notAsked: true},
		{name: "time limit", record: completedRecruitmentRecord(), endReason: "timed_out", overall: &zeroed, outcome: domain.RubricComplete, notAsked: true},
		{name: "recording failed then timed out", record: completedRecruitmentRecord(), endReason: "timed_out", delivered: true, recordingFailed: true, overall: &covered, outcome: domain.RubricPartial},
		{name: "recording failed then left", record: completedRecruitmentRecord(), endReason: "left", delivered: true, recordingFailed: true, overall: &covered, outcome: domain.RubricPartial},
		{name: "recruitment abandoned", record: completedRecruitmentRecord(), endReason: "abandoned", outcome: domain.RubricWithheld, reason: domain.WithheldPartialSession},
		{name: "recruitment abandoned after a recording failure", record: completedRecruitmentRecord(), endReason: "abandoned", delivered: true, recordingFailed: true, overall: &covered, outcome: domain.RubricPartial},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := threeQuestionsTwoAnswered(tc.record, tc.endReason)
			repo.questions[2].Delivered, repo.questions[2].RecordingFailed = tc.delivered, tc.recordingFailed
			saved := evaluate(t, repo, pointsGrader(workedExamplePoints()))
			if saved.Outcome != tc.outcome || saved.Reason != tc.reason {
				t.Fatalf("outcome = %s/%s, want %s/%s", saved.Outcome, saved.Reason, tc.outcome, tc.reason)
			}
			if (saved.Overall == nil) != (tc.overall == nil) || (tc.overall != nil && !closeEnough(*saved.Overall, *tc.overall)) {
				t.Fatalf("overall = %v, want %v", saved.Overall, tc.overall)
			}
			if tc.notAsked && len(saved.Questions) != 3 {
				t.Fatalf("questions = %+v, want the unanswered one counted", saved.Questions)
			}
			for _, q := range saved.Questions {
				if q.Position == 3 && q.NotAsked != tc.notAsked {
					t.Fatalf("question 3 = %+v, want NotAsked %v", q, tc.notAsked)
				}
			}
		})
	}
}

func TestEvaluateLeavingWithoutAnyAnswerScoresZero(t *testing.T) {
	repo := workedExampleRepository()
	repo.record.EndReason = ptr("left")
	repo.turns = nil
	grader := pointsGrader(nil)
	saved := evaluate(t, repo, grader)
	if saved.Overall == nil || *saved.Overall != 0 || grader.calls() != 0 {
		t.Fatalf("saved = %+v, calls = %d, want 0 without a model call", saved, grader.calls())
	}
}

func TestReportSaysWhetherAnUnansweredQuestionCounted(t *testing.T) {
	repo := evaluatedRepository(evaluatedRecord(completedRecruitmentRecord(), ptr(36.0), "complete", nil))
	repo.turns = answeredTurns()[:2] // question 2 has no turn but has criterion rows: a zero
	report := reportFor(t, repo, scoringRecruiterID, recruiterRole)
	if q := report.GradedQuestions[1]; q.Status != domain.QuestionNotAnswered || !q.CountedAsZero {
		t.Fatalf("question 2 = %+v, want not answered and counted as zero", q)
	}
	if q := report.GradedQuestions[2]; q.Status != domain.QuestionNotAnswered || q.CountedAsZero {
		t.Fatalf("question 3 = %+v, want not answered and left out", q)
	}

	// Retention clears the answer text but keeps the turns: the grading stays a grading.
	repo.turns = answeredTurns()
	for i := range repo.turns {
		repo.turns[i].Answer = nil
	}
	report = reportFor(t, repo, scoringRecruiterID, recruiterRole)
	if q := report.GradedQuestions[1]; q.Status != domain.QuestionGraded || q.CountedAsZero {
		t.Fatalf("question 2 after retention = %+v, want graded", q)
	}
}

func TestReportNamesTheQuestionsNothingAnswered(t *testing.T) {
	repo := evaluatedRepository(evaluatedRecord(completedRecruitmentRecord(), ptr(36.0), "complete", nil))
	repo.turns = answeredTurns()[:2]
	repo.assigned = []domain.AssignedQuestion{
		{QuestionNumber: 1, Question: "Q1", Delivered: true},
		{QuestionNumber: 2, Question: "Q2", Delivered: true},
		{QuestionNumber: 3, Question: "Q3"},
	}
	report := reportFor(t, repo, scoringRecruiterID, recruiterRole)
	if q := report.GradedQuestions[1]; q.Question == nil || *q.Question != "Q2" || q.NotAsked {
		t.Fatalf("question 2 = %+v, want its text, asked", q)
	}
	if q := report.GradedQuestions[2]; q.Question == nil || *q.Question != "Q3" || !q.NotAsked {
		t.Fatalf("question 3 = %+v, want its text, not asked", q)
	}
}
