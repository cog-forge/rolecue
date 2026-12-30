package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// platformSpend selects successful coin payments to the system. Like the wallet's admin.sql, it leaves out
// Marketplace trades (paid to a user) and Admin adjustments. Rows without a key are kept, hence the COALESCE.
const platformSpend = `status = 'success' AND currency = 'COIN' AND lower("to") = 'system' AND COALESCE(idempotency_key, '') NOT LIKE 'adj1:%'`

// Repository runs direct indexed PostgreSQL queries for goals, coaching insights,
// recruiter hiring intelligence, and per-account usage (zero-rollup MVP).
type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

// RoleProfileMeta holds minimal ownership and metadata for a Role Profile.
type RoleProfileMeta struct {
	ID          uuid.UUID
	CandidateID uuid.UUID
	Title       string
}

// JobPostingMeta holds ownership, timing, capacity, and JD signals for a Job Posting.
type JobPostingMeta struct {
	ID                  uuid.UUID
	RecruiterID         uuid.UUID
	Title               string
	Status              string
	PublishedAt         *time.Time
	CreatedAt           time.Time
	InterviewSlot       *int32
	ErasedInterviews    int32
	SalaryMin           *int32
	SalaryMax           *int32
	RequirementCount    int32
	InterviewDuration   *int32
	TargetQuestionCount *int32
}

// CandidatePracticeSnapshot aggregates all DB facts for one Role Profile's insights.
type CandidatePracticeSnapshot struct {
	CompletedSessions int32
	SessionsThisWeek  int32
	LatestAvgScore    *float64
	TopicGaps         []domain.RoadmapTopicGap
	DifficultyStats   []domain.DifficultyStat
	QuestionTypeStats []domain.QuestionTypeStat
	MetricTrend       []domain.MetricTrendPoint
	TurnScatter       []domain.TurnScatterPoint
	Reflex            domain.ReflexSummary
}

// AccountMeta holds identity & plan tier for usage reporting.
type AccountMeta struct {
	ID       uuid.UUID
	Role     string
	PlanTier string
}

// QuotaState holds current usage and effective limits for one account.
type QuotaState struct {
	DailyAIUsed            int64
	DailyAILimit           int64
	ActivePostingsUsed     int64
	MaxActivePostingsLimit int64
	ReusableQuestionsUsed  int64
	ReusableQuestionsLimit int64
}

// AdminAICostSnapshot holds billed and actor AI cost metrics for Admin view.
type AdminAICostSnapshot struct {
	BilledCallsWindow    int64
	ActorCallsWindow     int64
	BilledCostUSD        string
	AllTimeCostUSD       string
	UnpricedCallsWindow  int64
	UnpricedCallsAllTime int64
	CoinsDeposited       int64
	CoinsSpent           int64
	ByTask               []domain.AICostByTask
}

func (r *Repository) RoleProfileMeta(ctx context.Context, roleProfileID, candidateID uuid.UUID) (RoleProfileMeta, error) {
	var m RoleProfileMeta
	err := r.pool.QueryRow(ctx, `
		SELECT id, candidate_id, title
		FROM public.role_profiles
		WHERE id = $1 AND candidate_id = $2
	`, roleProfileID, candidateID).Scan(&m.ID, &m.CandidateID, &m.Title)
	if errors.Is(err, pgx.ErrNoRows) {
		return RoleProfileMeta{}, apperror.New(apperror.CodeJDNotFound, "role profile not found")
	}
	if err != nil {
		return RoleProfileMeta{}, apperror.Wrap(apperror.CodeInternal, "could not read role profile", err)
	}
	return m, nil
}

func (r *Repository) ListCandidateRoleProfiles(ctx context.Context, candidateID uuid.UUID) ([]RoleProfileMeta, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, candidate_id, title
		FROM public.role_profiles
		WHERE candidate_id = $1
		ORDER BY created_at DESC, id DESC
		LIMIT 12
	`, candidateID)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not list role profiles", err)
	}
	defer rows.Close()

	var out []RoleProfileMeta
	for rows.Next() {
		var m RoleProfileMeta
		if err := rows.Scan(&m.ID, &m.CandidateID, &m.Title); err != nil {
			return nil, apperror.Wrap(apperror.CodeInternal, "could not scan role profile", err)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (r *Repository) GetCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) (*domain.CandidateGoal, error) {
	var g domain.CandidateGoal
	var targetDate *time.Time
	err := r.pool.QueryRow(ctx, `
		SELECT role_profile_id, weekly_sessions_target, target_score::float8, target_date,
		       priority_item_ids, created_at, updated_at
		FROM public.candidate_goals
		WHERE role_profile_id = $1 AND candidate_id = $2
	`, roleProfileID, candidateID).Scan(
		&g.RoleProfileID, &g.WeeklySessionsTarget, &g.TargetScore, &targetDate,
		&g.PriorityItemIDs, &g.CreatedAt, &g.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read candidate goal", err)
	}
	if targetDate != nil {
		formatted := targetDate.Format("2006-01-02")
		g.TargetDate = &formatted
	}
	if g.PriorityItemIDs == nil {
		g.PriorityItemIDs = []uuid.UUID{}
	}
	return &g, nil
}

func (r *Repository) UpsertCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID, in domain.UpsertCandidateGoalInput) (domain.CandidateGoal, error) {
	var targetDate *time.Time
	if in.TargetDate != nil && *in.TargetDate != "" {
		parsed, err := time.Parse("2006-01-02", *in.TargetDate)
		if err != nil {
			return domain.CandidateGoal{}, apperror.New(apperror.CodeValidation, "target_date must use YYYY-MM-DD format")
		}
		targetDate = &parsed
	}
	priorities := in.PriorityItemIDs
	if priorities == nil {
		priorities = []uuid.UUID{}
	}

	var g domain.CandidateGoal
	var savedDate *time.Time
	err := r.pool.QueryRow(ctx, `
		INSERT INTO public.candidate_goals (
			role_profile_id, candidate_id, weekly_sessions_target, target_score, target_date, priority_item_ids
		)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (role_profile_id) DO UPDATE
		SET weekly_sessions_target = EXCLUDED.weekly_sessions_target,
		    target_score = EXCLUDED.target_score,
		    target_date = EXCLUDED.target_date,
		    priority_item_ids = EXCLUDED.priority_item_ids,
		    updated_at = statement_timestamp()
		RETURNING role_profile_id, weekly_sessions_target, target_score::float8, target_date,
		          priority_item_ids, created_at, updated_at
	`, roleProfileID, candidateID, in.WeeklySessionsTarget, in.TargetScore, targetDate, priorities).Scan(
		&g.RoleProfileID, &g.WeeklySessionsTarget, &g.TargetScore, &savedDate,
		&g.PriorityItemIDs, &g.CreatedAt, &g.UpdatedAt,
	)
	if err != nil {
		return domain.CandidateGoal{}, apperror.Wrap(apperror.CodeInternal, "could not save candidate goal", err)
	}
	if savedDate != nil {
		formatted := savedDate.Format("2006-01-02")
		g.TargetDate = &formatted
	}
	if g.PriorityItemIDs == nil {
		g.PriorityItemIDs = []uuid.UUID{}
	}
	return g, nil
}

func (r *Repository) DeleteCandidateGoal(ctx context.Context, roleProfileID, candidateID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		DELETE FROM public.candidate_goals
		WHERE role_profile_id = $1 AND candidate_id = $2
	`, roleProfileID, candidateID)
	if err != nil {
		return apperror.Wrap(apperror.CodeInternal, "could not delete candidate goal", err)
	}
	return nil
}

func (r *Repository) ValidatePriorityItemIDs(ctx context.Context, roleProfileID uuid.UUID, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	var count int
	err := r.pool.QueryRow(ctx, `
		SELECT COUNT(DISTINCT ri.id)::int
		FROM public.roadmap_items ri
		JOIN public.roadmaps rm ON rm.id = ri.roadmap_id
		WHERE rm.role_profile_id = $1 AND ri.id = ANY($2::uuid[])
	`, roleProfileID, ids).Scan(&count)
	if err != nil {
		return apperror.Wrap(apperror.CodeInternal, "could not validate priority topics", err)
	}
	if count != len(ids) {
		return apperror.New(apperror.CodeValidation, "all priority_item_ids must belong to this role profile's roadmap")
	}
	return nil
}

func (r *Repository) CandidatePracticeSnapshot(ctx context.Context, roleProfileID uuid.UUID, priorityIDs []uuid.UUID, targetScore float64) (CandidatePracticeSnapshot, error) {
	var snap CandidatePracticeSnapshot

	// 1. Session counts and latest 3-session average score (strictly practice, completed, not injection_flagged).
	err := r.pool.QueryRow(ctx, `
		WITH valid_sessions AS (
			SELECT id, completed_at, score
			FROM public.interviews
			WHERE role_profile_id = $1
			  AND type = 'practice'
			  AND completed_at IS NOT NULL
			  AND evaluation_status = 'completed'
			  AND NOT injection_flagged
			ORDER BY completed_at DESC
		),
		recent AS (
			SELECT score FROM valid_sessions WHERE score IS NOT NULL LIMIT 3
		)
		SELECT
			(SELECT COUNT(*)::int FROM valid_sessions),
			(SELECT COUNT(*)::int FROM valid_sessions WHERE completed_at >= now() - interval '7 days'),
			(SELECT AVG(score)::float8 FROM recent)
	`, roleProfileID).Scan(&snap.CompletedSessions, &snap.SessionsThisWeek, &snap.LatestAvgScore)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read practice session summary", err)
	}

	// 2. Roadmap topic gaps (same scoring rules as Learning Roadmap: WindowSize=5 distinct core
	// questions, latest per core_question_id by interview completed_at, skipped/delivered-unanswered=0,
	// achieved only with a full window averaging >= AchievedThreshold).
	itemRows, err := r.pool.Query(ctx, `
		SELECT ri.id, ri.title
		FROM public.roadmaps rm
		JOIN public.roadmap_items ri ON ri.roadmap_id = rm.id
		WHERE rm.role_profile_id = $1
		ORDER BY ri.position ASC, ri.id ASC
	`, roleProfileID)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read roadmap items", err)
	}
	var topicItems []RoadmapTopicItem
	for itemRows.Next() {
		var it RoadmapTopicItem
		if err := itemRows.Scan(&it.ID, &it.Title); err != nil {
			itemRows.Close()
			return snap, apperror.Wrap(apperror.CodeInternal, "could not scan roadmap item", err)
		}
		topicItems = append(topicItems, it)
	}
	if err := itemRows.Err(); err != nil {
		itemRows.Close()
		return snap, err
	}
	itemRows.Close()

	var evidenceRows []RoadmapTopicEvidenceRow
	if len(topicItems) > 0 {
		evRows, err := r.pool.Query(ctx, `
			SELECT
				ri.id AS item_id,
				cq.id AS core_question_id,
				iq.interview_id,
				iq.position,
				i.completed_at,
				(iq.asked_at IS NOT NULL)::bool AS delivered,
				turns.answered::bool AS answered,
				turns.skipped::bool AS skipped,
				(iq.stt_failed_at IS NOT NULL)::bool AS recording_failed,
				iq.score::float8 AS score
			FROM public.roadmaps rm
			JOIN public.roadmap_items ri ON ri.roadmap_id = rm.id
			JOIN public.core_questions cq ON cq.roadmap_item_id = ri.id
			JOIN public.interview_questions iq ON iq.core_question_id = cq.id
			JOIN public.interviews i ON i.id = iq.interview_id AND i.role_profile_id = $1
			JOIN public.roadmap_assessments ra
			  ON ra.interview_id = iq.interview_id
			 AND ra.question_position = iq.position
			 AND ra.roadmap_item_id = ri.id
			CROSS JOIN LATERAL (
				SELECT (count(*) FILTER (WHERE NOT t.skipped) > 0)::bool AS answered,
				       (count(*) FILTER (WHERE t.kind = 'core' AND t.skipped) > 0)::bool AS skipped
				FROM (
					SELECT ct.kind, ct.skipped,
					       (count(*) FILTER (WHERE ct.kind = 'core') OVER (ORDER BY ct.position))::int AS question_number
					FROM public.conversation_turns ct
					WHERE ct.interview_id = iq.interview_id
				) t
				WHERE t.question_number = iq.position
			) turns
			WHERE rm.role_profile_id = $1
			  AND i.type = 'practice'
			  AND i.completed_at IS NOT NULL
			  AND i.evaluation_status = 'completed'
			  AND NOT i.injection_flagged
			ORDER BY ri.id, iq.interview_id, iq.position
		`, roleProfileID)
		if err != nil {
			return snap, apperror.Wrap(apperror.CodeInternal, "could not read roadmap topic evidence", err)
		}
		for evRows.Next() {
			var row RoadmapTopicEvidenceRow
			if err := evRows.Scan(
				&row.ItemID,
				&row.CoreQuestionID,
				&row.InterviewID,
				&row.Position,
				&row.CompletedAt,
				&row.Delivered,
				&row.Answered,
				&row.Skipped,
				&row.RecordingFailed,
				&row.QuestionScore,
			); err != nil {
				evRows.Close()
				return snap, apperror.Wrap(apperror.CodeInternal, "could not scan roadmap topic evidence", err)
			}
			evidenceRows = append(evidenceRows, row)
		}
		if err := evRows.Err(); err != nil {
			evRows.Close()
			return snap, err
		}
		evRows.Close()
	}

	gaps, err := ComputeRoadmapTopicGaps(topicItems, evidenceRows, priorityIDs)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not score roadmap topic gaps", err)
	}
	snap.TopicGaps = gaps

	// 3. Difficulty breakdown across valid practice sessions.
	diffRows, err := r.pool.Query(ctx, `
		SELECT
			cq.difficulty,
			COUNT(*)::int AS q_count,
			AVG(iq.score)::float8 AS avg_score,
			COALESCE(AVG(CASE WHEN iq.signal_source = 'skip' THEN 1.0 ELSE 0.0 END), 0)::float8 AS skip_rate
		FROM public.interview_questions iq
		JOIN public.interviews i ON i.id = iq.interview_id
		JOIN public.core_questions cq ON cq.id = iq.core_question_id
		WHERE i.role_profile_id = $1
		  AND i.type = 'practice'
		  AND i.completed_at IS NOT NULL
		  AND i.evaluation_status = 'completed'
		  AND NOT i.injection_flagged
		  AND (iq.score IS NOT NULL OR iq.signal_source = 'skip')
		GROUP BY cq.difficulty
		ORDER BY CASE cq.difficulty WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END
	`, roleProfileID)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read difficulty breakdown", err)
	}
	defer diffRows.Close()
	for diffRows.Next() {
		var d domain.DifficultyStat
		if err := diffRows.Scan(&d.Difficulty, &d.QuestionCount, &d.AvgScore, &d.SkipRate); err != nil {
			return snap, apperror.Wrap(apperror.CodeInternal, "could not scan difficulty stat", err)
		}
		snap.DifficultyStats = append(snap.DifficultyStats, d)
	}
	if err := diffRows.Err(); err != nil {
		return snap, err
	}

	// 4. Question type breakdown (from rubric.question_type).
	qtRows, err := r.pool.Query(ctx, `
		SELECT
			COALESCE(NULLIF(rb.question_type, ''), 'general') AS q_type,
			COUNT(*)::int AS q_count,
			AVG(iq.score)::float8 AS avg_score,
			COALESCE(AVG(CASE WHEN iq.signal_source = 'skip' THEN 1.0 ELSE 0.0 END), 0)::float8 AS skip_rate
		FROM public.interview_questions iq
		JOIN public.interviews i ON i.id = iq.interview_id
		JOIN public.core_questions cq ON cq.id = iq.core_question_id
		LEFT JOIN public.rubrics rb ON rb.id = cq.rubric_id
		WHERE i.role_profile_id = $1
		  AND i.type = 'practice'
		  AND i.completed_at IS NOT NULL
		  AND i.evaluation_status = 'completed'
		  AND NOT i.injection_flagged
		  AND (iq.score IS NOT NULL OR iq.signal_source = 'skip')
		GROUP BY 1
		ORDER BY q_count DESC, 1 ASC
	`, roleProfileID)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read question type breakdown", err)
	}
	defer qtRows.Close()
	for qtRows.Next() {
		var qt domain.QuestionTypeStat
		if err := qtRows.Scan(&qt.QuestionType, &qt.QuestionCount, &qt.AvgScore, &qt.SkipRate); err != nil {
			return snap, apperror.Wrap(apperror.CodeInternal, "could not scan question type stat", err)
		}
		snap.QuestionTypeStats = append(snap.QuestionTypeStats, qt)
	}
	if err := qtRows.Err(); err != nil {
		return snap, err
	}

	// 5. Metric trend across the last 10 valid practice sessions.
	trendRows, err := r.pool.Query(ctx, `
		WITH recent_interviews AS (
			SELECT id, completed_at
			FROM public.interviews
			WHERE role_profile_id = $1
			  AND type = 'practice'
			  AND completed_at IS NOT NULL
			  AND evaluation_status = 'completed'
			  AND NOT injection_flagged
			ORDER BY completed_at DESC
			LIMIT 10
		)
		SELECT ri.id, ri.completed_at, sd.metric_id, m.name, sd.score::float8
		FROM recent_interviews ri
		JOIN public.score_details sd ON sd.interview_id = ri.id
		JOIN public.metrics m ON m.id = sd.metric_id
		WHERE sd.score IS NOT NULL
		ORDER BY ri.completed_at ASC, m.name ASC
	`, roleProfileID)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read metric trend", err)
	}
	defer trendRows.Close()
	for trendRows.Next() {
		var pt domain.MetricTrendPoint
		if err := trendRows.Scan(&pt.InterviewID, &pt.CompletedAt, &pt.MetricID, &pt.MetricName, &pt.Score); err != nil {
			return snap, apperror.Wrap(apperror.CodeInternal, "could not scan metric trend point", err)
		}
		snap.MetricTrend = append(snap.MetricTrend, pt)
	}
	if err := trendRows.Err(); err != nil {
		return snap, err
	}

	// 6. Reflex & steering signals (Median P50 + 60s outlier cap, excluding was_held / had_reconnect).
	var medThink, medSpeak *float64
	err = r.pool.QueryRow(ctx, `
		WITH valid_interviews AS (
			SELECT id, end_reason
			FROM public.interviews
			WHERE role_profile_id = $1
			  AND type = 'practice'
			  AND completed_at IS NOT NULL
			  AND evaluation_status = 'completed'
			  AND NOT injection_flagged
		),
		telem AS (
			SELECT tt.*
			FROM public.turn_telemetry tt
			JOIN valid_interviews vi ON vi.id = tt.interview_id
		),
		sigs AS (
			SELECT iq.signal
			FROM public.interview_questions iq
			JOIN valid_interviews vi ON vi.id = iq.interview_id
		)
		SELECT
			(SELECT COUNT(*)::int FROM telem WHERE input_mode = 'voice'),
			(SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY LEAST(client_thinking_ms, 60000))
			   FROM telem WHERE client_thinking_ms IS NOT NULL AND NOT was_held AND NOT had_reconnect),
			(SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY speaking_duration_ms)
			   FROM telem WHERE speaking_duration_ms IS NOT NULL AND input_mode = 'voice'),
			COALESCE((SELECT AVG(retake_count)::float8 FROM telem WHERE input_mode = 'voice'), 0),
			COALESCE((SELECT SUM(nudge_count)::int FROM telem), 0),
			COALESCE((SELECT SUM(repeat_count)::int FROM telem), 0),
			COALESCE((SELECT AVG(CASE WHEN low_confidence THEN 1.0 ELSE 0.0 END)::float8 FROM telem WHERE input_mode = 'voice'), 0),
			(SELECT COUNT(*)::int FROM valid_interviews WHERE end_reason = 'stopped_early'),
			(SELECT COUNT(*)::int FROM sigs WHERE signal = 'weak'),
			(SELECT COUNT(*)::int FROM sigs WHERE signal = 'off_focus')
	`, roleProfileID).Scan(
		&snap.Reflex.VoiceTurnCount,
		&medThink,
		&medSpeak,
		&snap.Reflex.AvgRetakeCount,
		&snap.Reflex.TotalNudges,
		&snap.Reflex.TotalRepeats,
		&snap.Reflex.LowConfidenceRate,
		&snap.Reflex.StoppedEarlySessions,
		&snap.Reflex.WeakSignalQuestions,
		&snap.Reflex.OffFocusQuestions,
	)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read reflex telemetry", err)
	}
	if medThink != nil {
		v := int32(*medThink)
		snap.Reflex.MedianThinkingMs = &v
	}
	if medSpeak != nil {
		v := int32(*medSpeak)
		snap.Reflex.MedianSpeakingMs = &v
	}

	// 7. Score vs Thinking Time scatter points (last 40 graded core questions with clean thinking time).
	scatterRows, err := r.pool.Query(ctx, `
		WITH core_turns AS (
			SELECT
				ct.interview_id,
				ct.position AS turn_position,
				ROW_NUMBER() OVER (PARTITION BY ct.interview_id ORDER BY ct.position ASC) AS core_pos
			FROM public.conversation_turns ct
			JOIN public.interviews i ON i.id = ct.interview_id
			WHERE i.role_profile_id = $1
			  AND i.type = 'practice'
			  AND i.completed_at IS NOT NULL
			  AND i.evaluation_status = 'completed'
			  AND NOT i.injection_flagged
			  AND ct.kind = 'core'
		)
		SELECT
			cq.difficulty,
			COALESCE(NULLIF(rb.question_type, ''), 'general') AS q_type,
			iq.score::float8,
			LEAST(tt.client_thinking_ms, 60000)::int
		FROM core_turns ct
		JOIN public.interview_questions iq ON iq.interview_id = ct.interview_id AND iq.position = ct.core_pos
		JOIN public.core_questions cq ON cq.id = iq.core_question_id
		LEFT JOIN public.rubrics rb ON rb.id = cq.rubric_id
		JOIN public.turn_telemetry tt ON tt.interview_id = ct.interview_id AND tt.position = ct.turn_position
		WHERE iq.score IS NOT NULL
		  AND tt.client_thinking_ms IS NOT NULL
		  AND NOT tt.was_held
		  AND NOT tt.had_reconnect
		ORDER BY tt.created_at DESC
		LIMIT 40
	`, roleProfileID)
	if err != nil {
		return snap, apperror.Wrap(apperror.CodeInternal, "could not read score vs thinking scatter", err)
	}
	defer scatterRows.Close()
	for scatterRows.Next() {
		var pt domain.TurnScatterPoint
		if err := scatterRows.Scan(&pt.Difficulty, &pt.QuestionType, &pt.Score, &pt.ClientThinkingMs); err != nil {
			return snap, apperror.Wrap(apperror.CodeInternal, "could not scan scatter point", err)
		}
		snap.TurnScatter = append(snap.TurnScatter, pt)
	}
	if err := scatterRows.Err(); err != nil {
		return snap, err
	}

	return snap, nil
}

// InterviewDelta computes Post-Session Delta for one completed practice interview compared against
// up to 3 prior completed practice sessions of the same Role Profile.
func (r *Repository) InterviewDelta(ctx context.Context, interviewID, candidateID uuid.UUID) (domain.InterviewDelta, error) {
	var d domain.InterviewDelta
	d.InterviewID = interviewID

	var completedAt time.Time
	err := r.pool.QueryRow(ctx, `
		SELECT i.role_profile_id, i.completed_at, i.score::float8
		FROM public.interviews i
		JOIN public.role_profiles rp ON rp.id = i.role_profile_id
		WHERE i.id = $1
		  AND rp.candidate_id = $2
		  AND i.type = 'practice'
		  AND i.completed_at IS NOT NULL
		  AND i.evaluation_status = 'completed'
		  AND NOT i.injection_flagged
	`, interviewID, candidateID).Scan(&d.RoleProfileID, &completedAt, &d.CurrentScore)
	if errors.Is(err, pgx.ErrNoRows) {
		return d, apperror.New(apperror.CodeInterviewNotFound, "completed practice interview not found")
	}
	if err != nil {
		return d, apperror.Wrap(apperror.CodeInternal, "could not read interview for delta", err)
	}

	var curThink, baseThink *float64
	err = r.pool.QueryRow(ctx, `
		WITH prior_sessions AS (
			SELECT id, score
			FROM public.interviews
			WHERE role_profile_id = $1
			  AND type = 'practice'
			  AND completed_at IS NOT NULL
			  AND completed_at < $2
			  AND evaluation_status = 'completed'
			  AND NOT injection_flagged
			  AND id <> $3
			ORDER BY completed_at DESC
			LIMIT 3
		)
		SELECT
			(SELECT COUNT(*)::int FROM prior_sessions),
			(SELECT AVG(score)::float8 FROM prior_sessions WHERE score IS NOT NULL),
			(SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY LEAST(client_thinking_ms, 60000))
			   FROM public.turn_telemetry
			   WHERE interview_id = $3 AND client_thinking_ms IS NOT NULL AND NOT was_held AND NOT had_reconnect),
			(SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY LEAST(tt.client_thinking_ms, 60000))
			   FROM public.turn_telemetry tt
			   JOIN prior_sessions ps ON ps.id = tt.interview_id
			   WHERE tt.client_thinking_ms IS NOT NULL AND NOT tt.was_held AND NOT tt.had_reconnect),
			COALESCE((SELECT AVG(retake_count)::float8 FROM public.turn_telemetry WHERE interview_id = $3 AND input_mode = 'voice'), 0),
			(SELECT AVG(tt.retake_count)::float8 FROM public.turn_telemetry tt JOIN prior_sessions ps ON ps.id = tt.interview_id WHERE tt.input_mode = 'voice'),
			(SELECT COUNT(*)::int FROM public.interviews
			   WHERE role_profile_id = $1 AND type = 'practice' AND completed_at >= now() - interval '7 days'
			     AND evaluation_status = 'completed' AND NOT injection_flagged),
			(SELECT weekly_sessions_target FROM public.candidate_goals WHERE role_profile_id = $1)
	`, d.RoleProfileID, completedAt, interviewID).Scan(
		&d.BaselineSessionCount, &d.BaselineAvgScore,
		&curThink, &baseThink,
		&d.CurrentAvgRetakes, &d.BaselineAvgRetakes,
		&d.SessionsThisWeek, &d.WeeklyTarget,
	)
	if err != nil {
		return d, apperror.Wrap(apperror.CodeInternal, "could not compute interview delta", err)
	}
	if d.CurrentScore != nil && d.BaselineAvgScore != nil {
		delta := *d.CurrentScore - *d.BaselineAvgScore
		d.ScoreDelta = &delta
	}
	if curThink != nil {
		v := int32(*curThink)
		d.CurrentThinkingMs = &v
	}
	if baseThink != nil {
		v := int32(*baseThink)
		d.BaselineThinkingMs = &v
	}
	if d.CurrentThinkingMs != nil && d.BaselineThinkingMs != nil {
		diff := *d.CurrentThinkingMs - *d.BaselineThinkingMs
		d.ThinkingDeltaMs = &diff
	}

	mRows, err := r.pool.Query(ctx, `
		WITH prior_sessions AS (
			SELECT id
			FROM public.interviews
			WHERE role_profile_id = $1
			  AND type = 'practice'
			  AND completed_at IS NOT NULL
			  AND completed_at < $2
			  AND evaluation_status = 'completed'
			  AND NOT injection_flagged
			  AND id <> $3
			ORDER BY completed_at DESC
			LIMIT 3
		),
		prior_metrics AS (
			SELECT sd.metric_id, AVG(sd.score)::float8 AS avg_score
			FROM public.score_details sd
			JOIN prior_sessions ps ON ps.id = sd.interview_id
			WHERE sd.score IS NOT NULL
			GROUP BY sd.metric_id
		)
		SELECT m.name, sd.score::float8, pm.avg_score
		FROM public.score_details sd
		JOIN public.metrics m ON m.id = sd.metric_id
		LEFT JOIN prior_metrics pm ON pm.metric_id = sd.metric_id
		WHERE sd.interview_id = $3 AND sd.score IS NOT NULL
		ORDER BY m.name ASC
	`, d.RoleProfileID, completedAt, interviewID)
	if err != nil {
		return d, apperror.Wrap(apperror.CodeInternal, "could not read metric deltas", err)
	}
	defer mRows.Close()
	d.MetricDeltas = []domain.MetricDelta{}
	for mRows.Next() {
		var md domain.MetricDelta
		if err := mRows.Scan(&md.MetricName, &md.CurrentScore, &md.BaselineScore); err != nil {
			return d, apperror.Wrap(apperror.CodeInternal, "could not scan metric delta", err)
		}
		if md.BaselineScore != nil {
			diff := md.CurrentScore - *md.BaselineScore
			md.Delta = &diff
		}
		d.MetricDeltas = append(d.MetricDeltas, md)
	}
	return d, mRows.Err()
}

// --- Recruiter Goals & Hiring Intelligence ---

func (r *Repository) JobPostingMeta(ctx context.Context, postingID, recruiterID uuid.UUID) (JobPostingMeta, error) {
	var m JobPostingMeta
	err := r.pool.QueryRow(ctx, `
		SELECT
			jp.id, jp.recruiter_id, jp.title, jp.status::text,
			jp.published_at, jp.created_at, jp.interview_slot, jp.erased_interviews,
			jp.salary_min, jp.salary_max, jp.interview_duration, jp.target_question_count,
			(SELECT COUNT(*)::int FROM public.requirements req WHERE req.jd_id = jp.jd_id)
		FROM public.job_postings jp
		WHERE jp.id = $1 AND jp.recruiter_id = $2
	`, postingID, recruiterID).Scan(
		&m.ID, &m.RecruiterID, &m.Title, &m.Status,
		&m.PublishedAt, &m.CreatedAt, &m.InterviewSlot, &m.ErasedInterviews,
		&m.SalaryMin, &m.SalaryMax, &m.InterviewDuration, &m.TargetQuestionCount,
		&m.RequirementCount,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return JobPostingMeta{}, apperror.New(apperror.CodeJobPostingNotFound, "job posting not found")
	}
	if err != nil {
		return JobPostingMeta{}, apperror.Wrap(apperror.CodeInternal, "could not read job posting", err)
	}
	return m, nil
}

func (r *Repository) GetRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) (*domain.RecruiterGoal, error) {
	var g domain.RecruiterGoal
	var deadline time.Time
	err := r.pool.QueryRow(ctx, `
		SELECT job_posting_id, target_hires, target_deadline, min_score_threshold::float8,
		       target_applications, target_interviewed, target_qualified, created_at, updated_at
		FROM public.recruiter_goals
		WHERE job_posting_id = $1 AND recruiter_id = $2
	`, postingID, recruiterID).Scan(
		&g.JobPostingID, &g.TargetHires, &deadline, &g.MinScoreThreshold,
		&g.TargetApplications, &g.TargetInterviewed, &g.TargetQualified, &g.CreatedAt, &g.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read recruiter goal", err)
	}
	g.TargetDeadline = deadline.Format("2006-01-02")
	return &g, nil
}

func (r *Repository) UpsertRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID, in domain.UpsertRecruiterGoalInput) (domain.RecruiterGoal, error) {
	deadline, err := time.Parse("2006-01-02", in.TargetDeadline)
	if err != nil {
		return domain.RecruiterGoal{}, apperror.New(apperror.CodeValidation, "target_deadline must use YYYY-MM-DD format")
	}
	var g domain.RecruiterGoal
	var savedDeadline time.Time
	err = r.pool.QueryRow(ctx, `
		INSERT INTO public.recruiter_goals (
			job_posting_id, recruiter_id, target_hires, target_deadline, min_score_threshold,
			target_applications, target_interviewed, target_qualified
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (job_posting_id) DO UPDATE
		SET target_hires = EXCLUDED.target_hires,
		    target_deadline = EXCLUDED.target_deadline,
		    min_score_threshold = EXCLUDED.min_score_threshold,
		    target_applications = EXCLUDED.target_applications,
		    target_interviewed = EXCLUDED.target_interviewed,
		    target_qualified = EXCLUDED.target_qualified,
		    updated_at = statement_timestamp()
		RETURNING job_posting_id, target_hires, target_deadline, min_score_threshold::float8,
		          target_applications, target_interviewed, target_qualified, created_at, updated_at
	`, postingID, recruiterID, in.TargetHires, deadline, in.MinScoreThreshold,
		in.TargetApplications, in.TargetInterviewed, in.TargetQualified).Scan(
		&g.JobPostingID, &g.TargetHires, &savedDeadline, &g.MinScoreThreshold,
		&g.TargetApplications, &g.TargetInterviewed, &g.TargetQualified, &g.CreatedAt, &g.UpdatedAt,
	)
	if err != nil {
		return domain.RecruiterGoal{}, apperror.Wrap(apperror.CodeInternal, "could not save recruiter goal", err)
	}
	g.TargetDeadline = savedDeadline.Format("2006-01-02")
	return g, nil
}

func (r *Repository) DeleteRecruiterGoal(ctx context.Context, postingID, recruiterID uuid.UUID) error {
	_, err := r.pool.Exec(ctx, `
		DELETE FROM public.recruiter_goals
		WHERE job_posting_id = $1 AND recruiter_id = $2
	`, postingID, recruiterID)
	if err != nil {
		return apperror.Wrap(apperror.CodeInternal, "could not delete recruiter goal", err)
	}
	return nil
}

func (r *Repository) JobPostingFunnel(ctx context.Context, postingID uuid.UUID, erasedInterviews int32, minScore float64) (domain.FunnelCounts, error) {
	var f domain.FunnelCounts
	f.ErasedInterviews = erasedInterviews
	err := r.pool.QueryRow(ctx, `
		WITH app_stats AS (
			SELECT
				COUNT(*)::int AS applied,
				COUNT(*) FILTER (
					WHERE a.status IN ('interview_eligible', 'interviewed', 'approved')
					   OR (a.status = 'rejected' AND EXISTS (SELECT 1 FROM public.interviews i2 WHERE i2.application_id = a.id))
				)::int AS cv_approved,
				COUNT(*) FILTER (WHERE a.status = 'approved')::int AS hired,
				COUNT(*) FILTER (WHERE a.status = 'pending' AND a.created_at < now() - interval '48 hours')::int AS pending_48h
			FROM public.applications a
			WHERE a.job_posting_id = $1
		),
		int_stats AS (
			SELECT
				COUNT(*) FILTER (WHERE i.completed_at IS NOT NULL)::int AS completed_count,
				COUNT(*) FILTER (WHERE i.completed_at IS NULL)::int AS in_progress_count,
				COUNT(*) FILTER (WHERE i.completed_at IS NOT NULL AND i.score >= $2 AND NOT i.injection_flagged)::int AS qualified,
				COUNT(*) FILTER (WHERE i.end_reason = 'timed_out')::int AS timed_out_count,
				COUNT(*) FILTER (WHERE i.end_reason = 'stopped_early')::int AS stopped_early_count,
				AVG(i.score) FILTER (WHERE i.completed_at IS NOT NULL AND i.score IS NOT NULL AND NOT i.injection_flagged)::float8 AS avg_score
			FROM public.interviews i
			JOIN public.applications a ON a.id = i.application_id
			WHERE a.job_posting_id = $1
		)
		SELECT
			app_stats.applied, app_stats.cv_approved, app_stats.hired, app_stats.pending_48h,
			int_stats.completed_count, int_stats.in_progress_count, int_stats.qualified,
			int_stats.timed_out_count, int_stats.stopped_early_count, int_stats.avg_score
		FROM app_stats, int_stats
	`, postingID, minScore).Scan(
		&f.Applied, &f.CVApproved, &f.Hired, &f.PendingCVOver48h,
		&f.CompletedCount, &f.InProgressCount, &f.Qualified,
		&f.TimedOutCount, &f.StoppedEarlyCount, &f.AvgScore,
	)
	if err != nil {
		return f, apperror.Wrap(apperror.CodeInternal, "could not read posting funnel", err)
	}
	f.Interviewed = f.CompletedCount + erasedInterviews
	if f.Applied > 0 {
		f.CVPassRate = float64(f.CVApproved) / float64(f.Applied)
	}
	if f.CompletedCount > 0 {
		f.QualificationRate = float64(f.Qualified) / float64(f.CompletedCount)
	}
	return f, nil
}

// AnonymizedQuestionHealth aggregates question difficulty and friction strictly at the posting/question level
// (Fairness Boundary: never per candidate, only returned when sample_count >= RecruiterMinSampleSize).
// Maps core conversation_turns to interview_questions via ROW_NUMBER() so wording edits never break telemetry joins.
func (r *Repository) AnonymizedQuestionHealth(ctx context.Context, postingID uuid.UUID) ([]domain.AnonymizedQuestionHealth, error) {
	rows, err := r.pool.Query(ctx, `
		WITH core_turns AS (
			SELECT
				ct.interview_id,
				ct.position AS turn_position,
				ROW_NUMBER() OVER (PARTITION BY ct.interview_id ORDER BY ct.position ASC) AS core_pos
			FROM public.conversation_turns ct
			JOIN public.interviews i ON i.id = ct.interview_id
			JOIN public.applications a ON a.id = i.application_id
			WHERE a.job_posting_id = $1
			  AND i.completed_at IS NOT NULL
			  AND NOT i.injection_flagged
			  AND ct.kind = 'core'
		)
		SELECT
			cq.id,
			cq.content,
			cq.difficulty,
			COUNT(DISTINCT a.candidate_id)::int AS sample_count,
			CASE WHEN COUNT(DISTINCT a.candidate_id) FILTER (WHERE iq.score IS NOT NULL) >= $2
				THEN AVG(iq.score)::float8
				ELSE NULL
			END AS avg_score,
			COALESCE(AVG(CASE WHEN iq.signal_source = 'skip' THEN 1.0 ELSE 0.0 END), 0)::float8 AS skip_rate,
			CASE WHEN COUNT(DISTINCT a.candidate_id) FILTER (WHERE tt.interview_id IS NOT NULL) >= $2
				THEN COALESCE(AVG(tt.repeat_count) FILTER (WHERE tt.interview_id IS NOT NULL), 0)::float8
				ELSE 0
			END AS avg_repeats
		FROM public.interview_questions iq
		JOIN public.interviews i ON i.id = iq.interview_id
		JOIN public.applications a ON a.id = i.application_id
		JOIN public.core_questions cq ON cq.id = iq.core_question_id
		LEFT JOIN core_turns ct ON ct.interview_id = iq.interview_id AND ct.core_pos = iq.position
		LEFT JOIN public.turn_telemetry tt ON tt.interview_id = ct.interview_id AND tt.position = ct.turn_position
		WHERE a.job_posting_id = $1
		  AND i.completed_at IS NOT NULL
		  AND NOT i.injection_flagged
		  AND (ct.turn_position IS NOT NULL OR iq.score IS NOT NULL OR iq.signal_source = 'skip')
		GROUP BY cq.id, cq.content, cq.difficulty
		HAVING COUNT(DISTINCT a.candidate_id) >= $2
		ORDER BY skip_rate DESC, avg_score ASC NULLS LAST
		LIMIT 10
	`, postingID, domain.RecruiterMinSampleSize)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read anonymized question health", err)
	}
	defer rows.Close()

	var out []domain.AnonymizedQuestionHealth
	for rows.Next() {
		var q domain.AnonymizedQuestionHealth
		if err := rows.Scan(&q.CoreQuestionID, &q.Content, &q.Difficulty, &q.SampleCount, &q.AvgScore, &q.SkipRate, &q.AvgRepeats); err != nil {
			return nil, apperror.Wrap(apperror.CodeInternal, "could not scan question health", err)
		}
		out = append(out, q)
	}
	return out, rows.Err()
}

// JobPostingScores returns anonymized completed interview scores for client-side threshold simulation.
func (r *Repository) JobPostingScores(ctx context.Context, postingID uuid.UUID) ([]float64, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT i.score::float8
		FROM public.interviews i
		JOIN public.applications a ON a.id = i.application_id
		WHERE a.job_posting_id = $1
		  AND i.completed_at IS NOT NULL
		  AND i.score IS NOT NULL
		  AND NOT i.injection_flagged
		ORDER BY i.score ASC
	`, postingID)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read posting score distribution", err)
	}
	defer rows.Close()
	out := []float64{}
	for rows.Next() {
		var s float64
		if err := rows.Scan(&s); err != nil {
			return nil, apperror.Wrap(apperror.CodeInternal, "could not scan score", err)
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// --- Per-Account Usage ---

func (r *Repository) AccountMeta(ctx context.Context, userID uuid.UUID) (AccountMeta, error) {
	var m AccountMeta
	err := r.pool.QueryRow(ctx, `
		SELECT u.id, COALESCE(u.role, 'candidate')::text, COALESCE(uc.plan_tier, 'standard')
		FROM public.users u
		LEFT JOIN public.user_configs uc ON uc.user_id = u.id
		WHERE u.id = $1
	`, userID).Scan(&m.ID, &m.Role, &m.PlanTier)
	if errors.Is(err, pgx.ErrNoRows) {
		return AccountMeta{}, apperror.New(apperror.CodeAccountNotFound, "account not found")
	}
	if err != nil {
		return AccountMeta{}, apperror.Wrap(apperror.CodeInternal, "could not read account", err)
	}
	return m, nil
}

func (r *Repository) QuotaState(ctx context.Context, userID uuid.UUID) (QuotaState, error) {
	var q QuotaState
	err := r.pool.QueryRow(ctx, `
		WITH sys AS (
			SELECT daily_ai_actions_limit, max_active_job_postings, reusable_question_bank_limit
			FROM public.business_settings
			ORDER BY version DESC
			LIMIT 1
		),
		ov AS (
			SELECT daily_ai_actions_limit, max_active_job_postings, question_bank_limit
			FROM public.user_configs
			WHERE user_id = $1
		)
		SELECT
			COALESCE((SELECT calls::bigint FROM public.llm_usage WHERE user_id = $1 AND day = CURRENT_DATE), 0),
			COALESCE((SELECT daily_ai_actions_limit FROM ov), (SELECT daily_ai_actions_limit FROM sys), 100)::bigint,
			(SELECT COUNT(*)::bigint FROM public.job_postings WHERE recruiter_id = $1 AND status <> 'closed'),
			COALESCE((SELECT max_active_job_postings FROM ov), (SELECT max_active_job_postings FROM sys), 20)::bigint,
			(SELECT COUNT(*)::bigint FROM public.reusable_questions WHERE owner_id = $1 AND is_active),
			(COALESCE((SELECT question_bank_limit FROM ov), (SELECT reusable_question_bank_limit FROM sys), 100)::bigint +
			 COALESCE((SELECT sum(questions)::bigint FROM public.bank_capacity_purchases WHERE owner_id = $1 AND starts_at <= now() AND expires_at > now()), 0))
	`, userID).Scan(
		&q.DailyAIUsed, &q.DailyAILimit,
		&q.ActivePostingsUsed, &q.MaxActivePostingsLimit,
		&q.ReusableQuestionsUsed, &q.ReusableQuestionsLimit,
	)
	if err != nil {
		return q, apperror.Wrap(apperror.CodeInternal, "could not read account quotas", err)
	}
	return q, nil
}

func (r *Repository) CandidateUsageStats(ctx context.Context, userID uuid.UUID, window domain.UsageWindow) (domain.CandidateUsage, error) {
	var u domain.CandidateUsage
	err := r.pool.QueryRow(ctx, `
		WITH owned_practice AS (
			SELECT i.id, i.started_at, i.completed_at
			FROM public.interviews i
			JOIN public.role_profiles rp ON rp.id = i.role_profile_id
			WHERE rp.candidate_id = $1 AND i.type = 'practice'
		)
		SELECT
			(SELECT COUNT(*)::bigint FROM owned_practice WHERE started_at >= $2 AND started_at < $3),
			(SELECT COUNT(*)::bigint FROM owned_practice WHERE completed_at IS NOT NULL AND started_at >= $2 AND started_at < $3),
			(SELECT COUNT(*)::bigint FROM public.conversation_turns ct
			   JOIN owned_practice op ON op.id = ct.interview_id
			   WHERE op.started_at >= $2 AND op.started_at < $3 AND NOT ct.skipped),
			COALESCE((SELECT SUM(tt.speaking_duration_ms)::bigint FROM public.turn_telemetry tt
			   JOIN owned_practice op ON op.id = tt.interview_id
			   WHERE op.started_at >= $2 AND op.started_at < $3), 0),
			(SELECT COUNT(DISTINCT DATE(started_at AT TIME ZONE 'UTC'))::bigint FROM owned_practice WHERE started_at >= $2 AND started_at < $3),
			COALESCE((SELECT SUM(amount)::bigint FROM public.transactions
			   WHERE "from" = $1::text AND `+platformSpend+` AND created_at >= $2 AND created_at < $3), 0),
			(SELECT COUNT(*)::bigint FROM public.role_profiles WHERE candidate_id = $1),
			(SELECT COUNT(*)::bigint FROM public.applications WHERE candidate_id = $1)
	`, userID, window.From.UTC(), window.To.UTC()).Scan(
		&u.PracticeSessionsTotal, &u.PracticeSessionsCompleted,
		&u.QuestionsAnswered, &u.TotalSpeakingMs,
		&u.ActiveDaysInWindow, &u.CoinsSpentInWindow,
		&u.RoleProfilesCount, &u.ApplicationsCount,
	)
	if err != nil {
		return u, apperror.Wrap(apperror.CodeInternal, "could not read candidate usage", err)
	}
	return u, nil
}

func (r *Repository) RecruiterUsageStats(ctx context.Context, userID uuid.UUID, window domain.UsageWindow) (domain.RecruiterUsage, error) {
	var u domain.RecruiterUsage
	err := r.pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*)::bigint FROM public.job_postings WHERE recruiter_id = $1 AND status <> 'closed'),
			(SELECT COUNT(*)::bigint FROM public.job_postings WHERE recruiter_id = $1),
			(SELECT COUNT(*)::bigint FROM public.reusable_questions WHERE owner_id = $1 AND is_active),
			(SELECT COUNT(*)::bigint FROM public.applications a
			   JOIN public.job_postings jp ON jp.id = a.job_posting_id
			   WHERE jp.recruiter_id = $1 AND a.created_at >= $2 AND a.created_at < $3),
			(SELECT COUNT(*)::bigint FROM public.interviews i
			   JOIN public.applications a ON a.id = i.application_id
			   JOIN public.job_postings jp ON jp.id = a.job_posting_id
			   WHERE jp.recruiter_id = $1 AND i.started_at >= $2 AND i.started_at < $3),
			(SELECT COUNT(*)::bigint FROM public.interviews i
			   JOIN public.applications a ON a.id = i.application_id
			   JOIN public.job_postings jp ON jp.id = a.job_posting_id
			   LEFT JOIN public.recruiter_goals rg ON rg.job_posting_id = jp.id
			   WHERE jp.recruiter_id = $1
			     AND i.completed_at IS NOT NULL
			     AND NOT i.injection_flagged
			     AND i.score >= COALESCE(rg.min_score_threshold, 75)
			     AND i.completed_at >= $2 AND i.completed_at < $3),
			COALESCE((SELECT SUM(amount)::bigint FROM public.transactions
			   WHERE "from" = $1::text AND `+platformSpend+` AND created_at >= $2 AND created_at < $3), 0)
	`, userID, window.From.UTC(), window.To.UTC()).Scan(
		&u.ActivePostingsCount, &u.TotalPostingsCount, &u.ReusableQuestionsCount,
		&u.ApplicationsInWindow, &u.InterviewsConsumedWindow, &u.QualifiedInWindow,
		&u.CoinsSpentInWindow,
	)
	if err != nil {
		return u, apperror.Wrap(apperror.CodeInternal, "could not read recruiter usage", err)
	}
	if u.QualifiedInWindow > 0 {
		v := float64(u.CoinsSpentInWindow) / float64(u.QualifiedInWindow)
		u.CoinsPerQualified = &v
	}
	return u, nil
}

func (r *Repository) AdminAICostStats(ctx context.Context, userID uuid.UUID, windowDays int) (AdminAICostSnapshot, error) {
	var s AdminAICostSnapshot
	since := time.Now().UTC().AddDate(0, 0, -windowDays)
	err := r.pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*)::bigint FROM public.ai_usage_calls WHERE billed_user_id = $1 AND sent_at >= $2),
			(SELECT COUNT(*)::bigint FROM public.ai_usage_calls WHERE actor_user_id = $1 AND sent_at >= $2),
			COALESCE((SELECT SUM(cost_usd) FROM public.ai_usage_calls WHERE billed_user_id = $1 AND sent_at >= $2), 0)::text,
			COALESCE((SELECT SUM(cost_usd) FROM public.ai_usage_calls WHERE billed_user_id = $1), 0)::text,
			(SELECT COUNT(*) FILTER (WHERE cost_usd IS NULL)::bigint FROM public.ai_usage_calls WHERE billed_user_id = $1 AND sent_at >= $2),
			(SELECT COUNT(*) FILTER (WHERE cost_usd IS NULL)::bigint FROM public.ai_usage_calls WHERE billed_user_id = $1),
			COALESCE((SELECT SUM(amount)::bigint FROM public.transactions
			   WHERE "to" = $1::text AND status = 'success' AND payos_order_code <> '' AND created_at >= $2), 0),
			COALESCE((SELECT SUM(amount)::bigint FROM public.transactions
			   WHERE "from" = $1::text AND `+platformSpend+` AND created_at >= $2), 0)
	`, userID, since).Scan(
		&s.BilledCallsWindow, &s.ActorCallsWindow,
		&s.BilledCostUSD, &s.AllTimeCostUSD,
		&s.UnpricedCallsWindow, &s.UnpricedCallsAllTime,
		&s.CoinsDeposited, &s.CoinsSpent,
	)
	if err != nil {
		return s, apperror.Wrap(apperror.CodeInternal, "could not read admin AI cost stats", err)
	}

	rows, err := r.pool.Query(ctx, `
		SELECT
			task,
			COUNT(*)::bigint AS calls,
			COUNT(*) FILTER (WHERE status = 'succeeded')::bigint AS succeeded,
			COUNT(*) FILTER (WHERE status = 'failed')::bigint AS failed,
			COALESCE(SUM(cost_usd), 0)::text AS cost_usd,
			COUNT(*) FILTER (WHERE cost_usd IS NULL)::bigint AS unpriced_calls
		FROM public.ai_usage_calls
		WHERE billed_user_id = $1 AND sent_at >= $2
		GROUP BY task
		ORDER BY COALESCE(SUM(cost_usd), 0) DESC, calls DESC
		LIMIT 20
	`, userID, since)
	if err != nil {
		return s, apperror.Wrap(apperror.CodeInternal, "could not read AI cost breakdown by task", err)
	}
	defer rows.Close()
	for rows.Next() {
		var item domain.AICostByTask
		if err := rows.Scan(&item.Task, &item.Calls, &item.Succeeded, &item.Failed, &item.CostUSD, &item.UnpricedCalls); err != nil {
			return s, fmt.Errorf("scan ai cost by task: %w", err)
		}
		s.ByTask = append(s.ByTask, item)
	}
	if err := rows.Err(); err != nil {
		return s, err
	}
	return s, nil
}
