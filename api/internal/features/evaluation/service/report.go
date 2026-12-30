package service

import (
	"context"
	"math"
	"slices"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/google/uuid"
)

const (
	candidateRole          = "candidate"
	reportStatusInProgress = "in_progress"
)

// Report returns an interview's report to the viewers who may see it (KAN-336):
//   - the Candidate who owns a practice session sees all of it, except rubric text that is not a system
//     template (a practice bank only uses system templates; this is a second guard);
//   - the Candidate who owns a recruitment session sees only its status (not even the score, which the
//     Recruiter announces), because the summary, scores and answers are the Recruiter's evidence;
//   - the Recruiter of the posting of a recruitment session sees all of it.
//
// Everyone else gets INTERVIEW_NOT_FOUND, so an interview's existence does not leak. No reader ever gets an
// expected answer or a scoring guide: the report does not load them.
func (s *Scoring) Report(ctx context.Context, userID uuid.UUID, role string, interviewID uuid.UUID) (domain.Report, error) {
	record, err := s.repository.InterviewRecord(ctx, interviewID)
	if err != nil {
		return domain.Report{}, err
	}
	full, err := reportAccess(record, userID, role)
	if err != nil {
		return domain.Report{}, err
	}
	report := domain.Report{
		InterviewID:   record.ID,
		ApplicationID: record.ApplicationID,
		Type:          record.Type,
		Status:        reportStatus(record),
		StartedAt:     record.StartedAt,
		CompletedAt:   record.CompletedAt,
		EndReason:     record.EndReason,
		QuestionCount: record.QuestionCount,
	}
	if !full {
		// A recruitment Candidate only learns that the interview was submitted, not that its evaluation failed.
		if report.Status == domain.EvaluationFailed {
			report.Status = domain.EvaluationCompleted
		}
		return report, nil
	}
	// The report carries every question and answer, so a Recruiter's read is audited like a transcript read
	// (KAN-296), and fails closed: no audit row, no text.
	if role == recruiterRole {
		if record.ApplicationID == nil {
			return domain.Report{}, domain.ErrInterviewNotFound
		}
		if err := s.repository.RecordTranscriptRead(ctx, userID, *record.ApplicationID, interviewID); err != nil {
			return domain.Report{}, err
		}
	}
	flagged := record.InjectionFlagged
	report.InjectionFlagged = &flagged
	turns, err := s.repository.InterviewTurns(ctx, interviewID)
	if err != nil {
		return domain.Report{}, err
	}
	report.Questions = reportQuestions(turns)
	if record.CompletedAt != nil {
		if report.UnansweredQuestion, err = s.unanswered(ctx, record); err != nil {
			return domain.Report{}, err
		}
	}
	if record.EvaluationStatus != domain.EvaluationCompleted {
		return report, nil
	}
	results, err := s.repository.InterviewResults(ctx, interviewID)
	if err != nil {
		return domain.Report{}, err
	}
	report.OverallScore = record.Score
	report.Summary = record.Feedback
	if record.Feedback != nil {
		report.SummarySource = domain.SummarySourceAI
	}
	showPrivateRubrics := role == recruiterRole
	report.Scoring, report.Breakdown, report.GradedQuestions = s.explain(record, results, turns, showPrivateRubrics)
	if err = s.nameUnanswered(ctx, interviewID, report.GradedQuestions, role == recruiterRole); err != nil {
		return domain.Report{}, err
	}
	return report, nil
}

// unanswered says which delivered question the session ended without an answer to, and why.
func (s *Scoring) unanswered(ctx context.Context, record domain.InterviewRecord) (*domain.ReportUnanswered, error) {
	open, err := s.repository.UnansweredQuestion(ctx, record.ID)
	if err != nil || open == nil {
		return nil, err
	}
	reason := domain.UnansweredNotAnswered
	switch {
	case open.STTFailed:
		reason = domain.UnansweredRecordingFailed
	case record.EndReason != nil && *record.EndReason == domain.EndReasonTimedOut:
		reason = domain.UnansweredTimedOut
	}
	return &domain.ReportUnanswered{QuestionNumber: open.QuestionNumber, Question: open.Question, Reason: reason}, nil
}

// nameUnanswered adds the text of the questions nothing answered, and says which were never shown. Only the
// Recruiter reads the text of a question the Candidate never saw.
func (s *Scoring) nameUnanswered(ctx context.Context, interviewID uuid.UUID, graded []domain.ReportGradedQuestion, recruiter bool) error {
	if !slices.ContainsFunc(graded, func(q domain.ReportGradedQuestion) bool { return q.Status == domain.QuestionNotAnswered }) {
		return nil
	}
	assigned, err := s.repository.AssignedQuestions(ctx, interviewID)
	if err != nil {
		return err
	}
	for i := range graded {
		if graded[i].Status != domain.QuestionNotAnswered {
			continue
		}
		for _, q := range assigned {
			if q.QuestionNumber != graded[i].QuestionNumber {
				continue
			}
			graded[i].NotAsked = !q.Delivered
			if q.Delivered || recruiter {
				graded[i].Question = &q.Question
			}
		}
	}
	return nil
}

// explain turns the stored results into the report's explanation. A completed evaluation without an outcome
// predates rubric grading: it keeps its metric scores and overall and has no criterion results.
func (s *Scoring) explain(record domain.InterviewRecord, results domain.StoredResults, turns []domain.TurnRecord, showPrivateRubrics bool) (*domain.ReportScoring, []domain.ReportBreakdown, []domain.ReportGradedQuestion) {
	scoring := &domain.ReportScoring{
		Method: domain.ScoringMethodRubric, Outcome: record.ScoreOutcome, WithheldReason: record.ScoreWithheldReason,
		AssignedQuestions: record.QuestionCount, Decimals: s.policy.MetricDecimals,
	}
	if record.ScoreOutcome == nil {
		scoring.Method = domain.ScoringMethodLegacy
	}
	breakdown := make([]domain.ReportBreakdown, 0, len(results.Metrics))
	for _, m := range results.Metrics {
		breakdown = append(breakdown, domain.ReportBreakdown{
			MetricID: m.MetricID, Name: m.Name, Score: m.Score, Weight: m.Weight, QuestionCount: m.Questions, Evidence: m.Evidence,
		})
		if m.Weight != nil {
			scoring.WeightTotal += *m.Weight
		}
	}
	if scoring.Method == domain.ScoringMethodLegacy {
		return scoring, breakdown, []domain.ReportGradedQuestion{}
	}
	answered, skipped := map[int32]bool{}, map[int32]bool{}
	for _, turn := range turns {
		if turn.Kind == domain.TurnCore {
			if turn.Skipped {
				skipped[turn.QuestionNumber] = true
			} else {
				// A core turn is stored only with an answer; retention clears the text but keeps the turn.
				answered[turn.QuestionNumber] = true
			}
		}
		if turn.Answer != nil && strings.TrimSpace(*turn.Answer) != "" {
			answered[turn.QuestionNumber] = true
		}
	}
	criteria := map[int32][]domain.StoredCriterion{}
	for _, c := range results.Criteria {
		criteria[c.QuestionPosition] = append(criteria[c.QuestionPosition], c)
	}
	graded := make([]domain.ReportGradedQuestion, 0, len(results.Questions))
	for _, q := range results.Questions {
		visible := showPrivateRubrics || q.SystemRubric
		item := domain.ReportGradedQuestion{
			QuestionNumber: q.Position, Total: q.Score, Difficulty: difficultyOf(q),
			Metrics: []domain.ReportQuestionMetric{}, Criteria: []domain.ReportCriterion{},
		}
		if visible {
			item.RubricName = q.RubricName
		}
		if len(criteria[q.Position]) > 0 {
			scoring.GradedQuestions++
		}
		switch {
		case skipped[q.Position]:
			item.Status = domain.QuestionSkipped
		case len(criteria[q.Position]) > 0 && !answered[q.Position]:
			// Criterion rows without an answer are the zeros of a session that was left or stopped early.
			item.Status, item.CountedAsZero = domain.QuestionNotAnswered, true
		case len(criteria[q.Position]) > 0:
			item.Status = domain.QuestionGraded
		case answered[q.Position]:
			item.Status = domain.QuestionNotGradable
		default:
			item.Status = domain.QuestionNotAnswered
		}
		for _, c := range criteria[q.Position] {
			name := c.Name
			if !visible {
				name = ""
			}
			item.Criteria = append(item.Criteria, domain.ReportCriterion{
				CriterionID: c.CriterionID, Name: name, MetricID: c.MetricID, MetricName: c.MetricName,
				Points: c.Points, MaxPoints: c.MaxPoints, Evidence: c.Evidence, EvidencePosition: c.EvidencePosition, Feedback: c.Feedback,
			})
		}
		item.Earned, item.Max, item.Metrics = questionMetrics(criteria[q.Position], s.policy.MetricDecimals)
		graded = append(graded, item)
	}
	return scoring, breakdown, graded
}

// questionMetrics recomputes the metric scores inside one question from its stored criterion points, with the
// calculator's own arithmetic. The points are stored and the criteria are locked once used, so this is the
// value the session metric was built from, not a new judgement.
func questionMetrics(criteria []domain.StoredCriterion, decimals int) (earned, max int32, metrics []domain.ReportQuestionMetric) {
	metrics = []domain.ReportQuestionMetric{}
	if len(criteria) == 0 {
		return 0, 0, metrics
	}
	q := checkedQuestion{}
	names := map[uuid.UUID]string{}
	for _, c := range criteria {
		q.criteria = append(q.criteria, domain.CriterionPoints{CriterionID: c.CriterionID, MetricID: c.MetricID, MaxPoints: c.MaxPoints, Points: c.Points})
		names[c.MetricID] = c.MetricName
	}
	scored, _ := scoreQuestion(q, decimals, math.Pow10(decimals))
	for _, m := range scored.Metrics {
		metrics = append(metrics, domain.ReportQuestionMetric{MetricID: m.MetricID, Name: names[m.MetricID], Earned: m.Earned, Max: m.Max, Score: m.Score})
	}
	return scored.Earned, scored.Max, metrics
}

// reportAccess decides whether the viewer gets the full report. An error means the viewer may not see the
// interview at all.
func reportAccess(record domain.InterviewRecord, userID uuid.UUID, role string) (bool, error) {
	switch {
	case role == candidateRole && record.CandidateID == userID:
		return record.Type == domain.InterviewTypePractice, nil
	case role == recruiterRole && record.Type == domain.InterviewTypeRecruitment && record.RecruiterID != nil && *record.RecruiterID == userID:
		return true, nil
	default:
		return false, domain.ErrInterviewNotFound
	}
}

// reportStatus is in_progress until the interview is completed, then the evaluation status.
func reportStatus(record domain.InterviewRecord) string {
	if record.CompletedAt == nil {
		return reportStatusInProgress
	}
	return record.EvaluationStatus
}

// reportQuestions maps the stored questions to the report. Feedback is nil until the evaluation writes it.
func reportQuestions(turns []domain.TurnRecord) []domain.ReportQuestion {
	questions := make([]domain.ReportQuestion, 0, len(turns))
	for _, turn := range turns {
		questions = append(questions, domain.ReportQuestion(turn))
	}
	return questions
}

// difficultyOf is the difficulty the report shows for a question: the stored one, or medium for a question
// stored without one (the interview policy's reading of "no difficulty").
func difficultyOf(q domain.StoredQuestion) string {
	switch q.Difficulty {
	case "easy", "hard":
		return q.Difficulty
	}
	return "medium"
}
