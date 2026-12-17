package repository

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// FollowUpRecoveryRaw holds raw follow-up recovery counts for one Role Profile.
type FollowUpRecoveryRaw struct {
	FollowUpQuestionCount int32
	RecoveredCount        int32
}

// PreFlightRaw holds deterministic signals used to score a Job Posting before Admin submission.
type PreFlightRaw struct {
	JobPostingID        uuid.UUID
	Status              string
	SubmissionCount     int32
	LastRejectReason    *string
	SeniorityLevel      string
	RequiredSkillCount  int32
	TotalQuestionCount  int32
	IncompleteGrading   int32
	DistinctDifficulty  int32
	UnresolvedComments  int32
	SalaryMin           *int32
	SalaryMax           *int32
	InterviewDuration   *int32
	TargetQuestionCount *int32
}

// VideoTimelineQuestionRaw is one core question's timing and score on a recruitment interview.
type VideoTimelineQuestionRaw struct {
	Position       int32
	CoreQuestionID uuid.UUID
	QuestionText   string
	Difficulty     string
	AskedAt        *time.Time
	Score          *float64
}

// VideoTimelineRaw holds interview clock anchors, questions, and video analysis events for an Application.
type VideoTimelineRaw struct {
	ApplicationID      uuid.UUID
	InterviewID        uuid.UUID
	StartedAt          time.Time
	RecordingStartedAt *time.Time
	CompletedAt        *time.Time
	AnalysisStatus     string
	Summary            *string
	Events             []domain.VideoTimelineEvent
	Questions          []VideoTimelineQuestionRaw
}

// CandidateDepthAndTraps computes Follow-up Recovery counts and Top Rubric "Zero-Point Traps" (n >= 5)
// across valid completed practice sessions of roleProfileID.
func (r *Repository) CandidateDepthAndTraps(ctx context.Context, roleProfileID uuid.UUID) (FollowUpRecoveryRaw, []domain.ZeroPointTrap, error) {
	var rec FollowUpRecoveryRaw

	// 1. Follow-up Recovery: questions that had at least one follow-up turn, and how many of them
	// achieved >= 70 OR earned points directly evidenced on a follow_up turn via evidence_turn_position.
	err := r.pool.QueryRow(ctx, `
		WITH valid_interviews AS (
			SELECT id
			FROM public.interviews
			WHERE role_profile_id = $1
			  AND type = 'practice'
			  AND completed_at IS NOT NULL
			  AND evaluation_status = 'completed'
			  AND NOT injection_flagged
		),
		fu_questions AS (
			SELECT DISTINCT
				iq.interview_id,
				iq.position AS question_position,
				iq.score
			FROM public.interview_questions iq
			JOIN valid_interviews vi ON vi.id = iq.interview_id
			WHERE iq.follow_up_asked_at IS NOT NULL
			  AND iq.score IS NOT NULL
		),
		evidenced_on_fu AS (
			SELECT DISTINCT ics.interview_id, ics.question_position
			FROM public.interview_criterion_scores ics
			JOIN public.conversation_turns ct
			  ON ct.interview_id = ics.interview_id
			 AND ct.position = ics.evidence_turn_position
			JOIN valid_interviews vi ON vi.id = ics.interview_id
			WHERE ct.kind = 'follow_up'
			  AND ics.points > 0
		)
		SELECT
			COUNT(*)::int,
			COUNT(*) FILTER (
				WHERE fq.score >= 70
				   OR EXISTS (
						SELECT 1 FROM evidenced_on_fu ef
						WHERE ef.interview_id = fq.interview_id
						  AND ef.question_position = fq.question_position
				   )
			)::int
		FROM fu_questions fq
	`, roleProfileID).Scan(&rec.FollowUpQuestionCount, &rec.RecoveredCount)
	if err != nil {
		return rec, nil, apperror.Wrap(apperror.CodeInternal, "could not compute follow-up recovery", err)
	}

	// 2. Top Rubric "Zero-Point Traps" (strictly system rubrics or candidate's own practice rubrics, n >= 5).
	rows, err := r.pool.Query(ctx, `
		SELECT
			rc.name AS criterion_name,
			m.name AS metric_name,
			COUNT(*)::int AS attempts,
			COUNT(*) FILTER (WHERE ics.points = 0)::int AS zero_count,
			COALESCE(AVG(CASE WHEN ics.points = 0 THEN 1.0 ELSE 0.0 END), 0)::float8 AS zero_rate,
			COALESCE(AVG(CASE WHEN rc.max_points > 0 THEN ics.points::float8 / rc.max_points::float8 ELSE 0.0 END), 0)::float8 AS avg_ratio
		FROM public.interview_criterion_scores ics
		JOIN public.interviews i ON i.id = ics.interview_id
		JOIN public.rubric_criteria rc ON rc.id = ics.rubric_criterion_id
		JOIN public.metrics m ON m.id = rc.metric_id
		WHERE i.role_profile_id = $1
		  AND i.type = 'practice'
		  AND i.completed_at IS NOT NULL
		  AND i.evaluation_status = 'completed'
		  AND NOT i.injection_flagged
		  -- A question the session never reached has criterion zeros for the overall only, not a real attempt.
		  AND NOT EXISTS (
				SELECT 1 FROM public.interview_questions iq
				WHERE iq.interview_id = ics.interview_id AND iq.position = ics.question_position
				  AND iq.asked_at IS NULL AND iq.score IS NULL
		  )
		GROUP BY rc.name, m.name
		HAVING COUNT(*) >= 5
		   AND (AVG(CASE WHEN ics.points = 0 THEN 1.0 ELSE 0.0 END) >= 0.25
		        OR AVG(CASE WHEN rc.max_points > 0 THEN ics.points::float8 / rc.max_points::float8 ELSE 0.0 END) < 0.55)
		ORDER BY zero_rate DESC, avg_ratio ASC, attempts DESC
		LIMIT 5
	`, roleProfileID)
	if err != nil {
		return rec, nil, apperror.Wrap(apperror.CodeInternal, "could not read rubric zero-point traps", err)
	}
	defer rows.Close()

	traps := []domain.ZeroPointTrap{}
	for rows.Next() {
		var t domain.ZeroPointTrap
		if err := rows.Scan(&t.CriterionName, &t.MetricName, &t.Attempts, &t.ZeroCount, &t.ZeroRate, &t.AvgRatio); err != nil {
			return rec, nil, apperror.Wrap(apperror.CodeInternal, "could not scan zero-point trap", err)
		}
		traps = append(traps, t)
	}
	return rec, traps, rows.Err()
}

// JobPostingPreFlightRaw reads all deterministic signals for Pre-Flight Moderation Readiness.
func (r *Repository) JobPostingPreFlightRaw(ctx context.Context, postingID, recruiterID uuid.UUID) (PreFlightRaw, error) {
	var raw PreFlightRaw
	err := r.pool.QueryRow(ctx, `
		SELECT
			jp.id,
			jp.status::text,
			jp.submission_count,
			jp.last_reject_reason,
			COALESCE(lv.name, 'Mid-level')::text AS seniority_level,
			(SELECT COUNT(*)::int FROM public.requirements req WHERE req.jd_id = jp.jd_id AND req.type = 'required'),
			(SELECT COUNT(*)::int FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id),
			(SELECT COUNT(*)::int FROM public.core_questions cq
			   WHERE cq.jd_id = jp.jd_id
			     AND (cq.rubric_id IS NULL OR cq.expected_answer IS NULL OR btrim(cq.expected_answer) = '')),
			(SELECT COUNT(DISTINCT cq.difficulty)::int FROM public.core_questions cq WHERE cq.jd_id = jp.jd_id),
			(SELECT COUNT(*)::int FROM public.core_questions cq
			   WHERE cq.jd_id = jp.jd_id AND cq.admin_comment IS NOT NULL AND btrim(cq.admin_comment) <> ''),
			jp.salary_min,
			jp.salary_max,
			jp.interview_duration,
			jp.target_question_count
		FROM public.job_postings jp
		LEFT JOIN public.job_descriptions jd ON jd.id = jp.jd_id
		LEFT JOIN public.levels lv ON lv.id = jd.level_id
		WHERE jp.id = $1 AND jp.recruiter_id = $2
	`, postingID, recruiterID).Scan(
		&raw.JobPostingID, &raw.Status, &raw.SubmissionCount, &raw.LastRejectReason,
		&raw.SeniorityLevel, &raw.RequiredSkillCount, &raw.TotalQuestionCount,
		&raw.IncompleteGrading, &raw.DistinctDifficulty, &raw.UnresolvedComments,
		&raw.SalaryMin, &raw.SalaryMax, &raw.InterviewDuration, &raw.TargetQuestionCount,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return raw, apperror.New(apperror.CodeJobPostingNotFound, "job posting not found")
	}
	if err != nil {
		return raw, apperror.Wrap(apperror.CodeInternal, "could not read preflight data", err)
	}
	return raw, nil
}

// ApplicationVideoTimelineData reads interview clock anchors, core question delivery timestamps,
// and video analysis events for a Recruiter's Application.
func (r *Repository) ApplicationVideoTimelineData(ctx context.Context, postingID, applicationID, recruiterID uuid.UUID) (VideoTimelineRaw, error) {
	var raw VideoTimelineRaw
	raw.ApplicationID = applicationID

	var eventsJSON []byte
	var analysisStatus *string
	err := r.pool.QueryRow(ctx, `
		SELECT
			i.id,
			i.started_at,
			i.recording_started_at,
			i.completed_at,
			ava.status,
			ava.summary,
			COALESCE(ava.events, '[]'::jsonb)
		FROM public.applications a
		JOIN public.job_postings jp ON jp.id = a.job_posting_id
		JOIN public.interviews i ON i.application_id = a.id
		LEFT JOIN public.application_video_analyses ava ON ava.application_id = a.id
		WHERE a.id = $1
		  AND a.job_posting_id = $2
		  AND jp.recruiter_id = $3
		ORDER BY i.started_at DESC
		LIMIT 1
	`, applicationID, postingID, recruiterID).Scan(
		&raw.InterviewID, &raw.StartedAt, &raw.RecordingStartedAt, &raw.CompletedAt,
		&analysisStatus, &raw.Summary, &eventsJSON,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return raw, apperror.New(apperror.CodeApplicationNotFound, "application interview not found")
	}
	if err != nil {
		return raw, apperror.Wrap(apperror.CodeInternal, "could not read video timeline", err)
	}
	if analysisStatus != nil {
		raw.AnalysisStatus = *analysisStatus
	} else {
		raw.AnalysisStatus = "not_requested"
	}
	if len(eventsJSON) > 0 {
		_ = json.Unmarshal(eventsJSON, &raw.Events)
	}

	qRows, err := r.pool.Query(ctx, `
		SELECT
			iq.position,
			cq.id,
			COALESCE(iq.spoken_text, cq.content)::text,
			cq.difficulty,
			iq.asked_at,
			iq.score::float8
		FROM public.interview_questions iq
		JOIN public.core_questions cq ON cq.id = iq.core_question_id
		WHERE iq.interview_id = $1
		  AND iq.asked_at IS NOT NULL
		ORDER BY iq.position ASC
	`, raw.InterviewID)
	if err != nil {
		return raw, apperror.Wrap(apperror.CodeInternal, "could not read timeline questions", err)
	}
	defer qRows.Close()
	for qRows.Next() {
		var q VideoTimelineQuestionRaw
		if err := qRows.Scan(&q.Position, &q.CoreQuestionID, &q.QuestionText, &q.Difficulty, &q.AskedAt, &q.Score); err != nil {
			return raw, apperror.Wrap(apperror.CodeInternal, "could not scan timeline question", err)
		}
		raw.Questions = append(raw.Questions, q)
	}
	return raw, qRows.Err()
}

// RecordVideoAnalysisAccess writes a recruiter_access_audit row for a video_analysis_view read.
// Mirrors videoanalysis/repository.RecordAccess so timeline views follow the same fail-closed audit policy.
func (r *Repository) RecordVideoAnalysisAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO public.recruiter_access_audit (recruiter_id, application_id, interview_id, action)
		VALUES ($1, $2, $3, 'video_analysis_view')
	`, recruiterID, applicationID, interviewID)
	if err != nil {
		return apperror.Wrap(apperror.CodeInternal, "could not record video analysis access", err)
	}
	return nil
}
