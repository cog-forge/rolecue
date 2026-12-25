package repository

import (
	"context"
	"fmt"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// ReusableQuestionRaw holds uncalibrated empirical stats for one active reusable question.
// Every metric is accompanied by its distinct-candidate count so no single candidate's telemetry
// can leak as an aggregate (Fairness Boundary: per-metric n >= 5 distinct candidates).
type ReusableQuestionRaw struct {
	ReusableQuestionID     uuid.UUID
	Difficulty             string
	SampleCount            int32
	CandidateCount         int32
	ScoredCandidateCount   int32
	RepeatCandidateCount   int32
	ThinkingCandidateCount int32
	AvgScore               *float64
	ScoreStddev            *float64
	SkipRate               float64
	RepeatRate             *float64
	AvgFollowUps           float64
	P50ThinkingMs          *int32
}

// ReusableBankCalibrationRaw aggregates anonymized performance across all active reusable questions
// owned by recruiterID (Fairness Boundary: no candidate or interview identifiers ever leave SQL).
func (r *Repository) ReusableBankCalibrationRaw(ctx context.Context, recruiterID uuid.UUID) ([]ReusableQuestionRaw, error) {
	rows, err := r.pool.Query(ctx, `
		WITH owned_bank AS (
			SELECT id, COALESCE(difficulty, 'medium') AS difficulty
			FROM public.reusable_questions
			WHERE owner_id = $1 AND is_active
		),
		valid_interviews AS (
			SELECT i.id, COALESCE(rp.candidate_id, a.candidate_id) AS candidate_id
			FROM public.interviews i
			LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
			LEFT JOIN public.applications a ON a.id = i.application_id
			WHERE i.completed_at IS NOT NULL
			  AND i.evaluation_status = 'completed'
			  AND NOT i.injection_flagged
		),
		core_turns AS (
			SELECT
				ct.interview_id,
				ct.position AS turn_position,
				ROW_NUMBER() OVER (PARTITION BY ct.interview_id ORDER BY ct.position ASC) AS core_pos
			FROM public.conversation_turns ct
			JOIN valid_interviews vi ON vi.id = ct.interview_id
			WHERE ct.kind = 'core'
		),
		follow_up_counts AS (
			SELECT
				ct.interview_id,
				SUM(CASE WHEN ct.kind = 'core' THEN 1 ELSE 0 END) OVER (PARTITION BY ct.interview_id ORDER BY ct.position ASC) AS core_pos,
				ct.kind
			FROM public.conversation_turns ct
			JOIN valid_interviews vi ON vi.id = ct.interview_id
		),
		fu_per_core AS (
			SELECT interview_id, core_pos, COUNT(*) FILTER (WHERE kind = 'follow_up')::int AS fu_count
			FROM follow_up_counts
			GROUP BY interview_id, core_pos
		)
		SELECT
			ob.id,
			ob.difficulty,
			COUNT(iq.interview_id)::int AS sample_count,
			COUNT(DISTINCT vi.candidate_id)::int AS candidate_count,
			COUNT(DISTINCT vi.candidate_id) FILTER (WHERE iq.score IS NOT NULL)::int AS scored_candidate_count,
			COUNT(DISTINCT vi.candidate_id) FILTER (WHERE tt.interview_id IS NOT NULL)::int AS repeat_candidate_count,
			COUNT(DISTINCT vi.candidate_id) FILTER (
				WHERE tt.client_thinking_ms IS NOT NULL AND NOT tt.was_held AND NOT tt.had_reconnect
			)::int AS thinking_candidate_count,
			AVG(iq.score)::float8 AS avg_score,
			STDDEV_SAMP(iq.score)::float8 AS score_stddev,
			COALESCE(AVG(CASE WHEN iq.signal_source = 'skip' THEN 1.0 ELSE 0.0 END), 0)::float8 AS skip_rate,
			AVG(CASE WHEN tt.repeat_count > 0 THEN 1.0 ELSE 0.0 END) FILTER (WHERE tt.interview_id IS NOT NULL)::float8 AS repeat_rate,
			COALESCE(AVG(COALESCE(fu.fu_count, 0)), 0)::float8 AS avg_follow_ups,
			PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY LEAST(tt.client_thinking_ms, 60000))
				FILTER (WHERE tt.client_thinking_ms IS NOT NULL AND NOT tt.was_held AND NOT tt.had_reconnect) AS p50_think
		FROM owned_bank ob
		LEFT JOIN public.core_questions cq ON cq.source_bank_question_id = ob.id
		LEFT JOIN public.interview_questions iq ON iq.core_question_id = cq.id
			AND (iq.score IS NOT NULL OR iq.signal_source = 'skip')
		LEFT JOIN valid_interviews vi ON vi.id = iq.interview_id
		LEFT JOIN core_turns ct ON ct.interview_id = vi.id AND ct.core_pos = iq.position
		LEFT JOIN public.turn_telemetry tt ON tt.interview_id = ct.interview_id AND tt.position = ct.turn_position
		LEFT JOIN fu_per_core fu ON fu.interview_id = vi.id AND fu.core_pos = iq.position
		WHERE iq.interview_id IS NULL OR vi.id IS NOT NULL
		GROUP BY ob.id, ob.difficulty
		ORDER BY candidate_count DESC, sample_count DESC, ob.id ASC
	`, recruiterID)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not read reusable bank calibration", err)
	}
	defer rows.Close()

	var out []ReusableQuestionRaw
	for rows.Next() {
		var row ReusableQuestionRaw
		var p50 *float64
		if err := rows.Scan(
			&row.ReusableQuestionID, &row.Difficulty,
			&row.SampleCount, &row.CandidateCount, &row.ScoredCandidateCount,
			&row.RepeatCandidateCount, &row.ThinkingCandidateCount,
			&row.AvgScore, &row.ScoreStddev, &row.SkipRate, &row.RepeatRate,
			&row.AvgFollowUps, &p50,
		); err != nil {
			return nil, apperror.Wrap(apperror.CodeInternal, "could not scan reusable bank calibration", err)
		}
		if p50 != nil {
			v := int32(*p50)
			row.P50ThinkingMs = &v
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// AdminUnitEconomicsData fetches interview-type economics, non-interview AI cost, plan-tier breakdown,
// and top inefficient accounts directly from source tables.
func (r *Repository) AdminUnitEconomicsData(ctx context.Context, windowDays int) (domain.AdminUnitEconomics, error) {
	since := time.Now().UTC().AddDate(0, 0, -windowDays)
	out := domain.AdminUnitEconomics{
		WindowDays:            windowDays,
		ByInterviewType:       map[string]domain.InterviewTypeEconomics{},
		NonInterviewAICostUSD: "0.0000",
		ByPlanTier:            []domain.PlanTierEconomics{},
		TopInefficient:        []domain.InefficientAccount{},
	}

	// 1. By interview type (practice vs recruitment) + non-interview AI cost (with unpriced call counts).
	rows, err := r.pool.Query(ctx, `
		SELECT
			i.type::text,
			COUNT(DISTINCT i.id)::bigint AS sessions,
			COALESCE(SUM(c.cost_usd), 0)::float8 AS total_cost,
			COUNT(*) FILTER (WHERE c.id IS NOT NULL AND c.cost_usd IS NULL)::bigint AS unpriced_calls
		FROM public.interviews i
		LEFT JOIN public.ai_usage_calls c ON c.interview_id = i.id AND c.sent_at >= $1
		WHERE i.started_at >= $1
		GROUP BY i.type
	`, since)
	if err != nil {
		return out, apperror.Wrap(apperror.CodeInternal, "could not read interview unit economics", err)
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var sessions int64
		var totalCost float64
		var unpriced int64
		if err := rows.Scan(&kind, &sessions, &totalCost, &unpriced); err != nil {
			return out, err
		}
		avg := 0.0
		if sessions > 0 {
			avg = totalCost / float64(sessions)
		}
		out.ByInterviewType[kind] = domain.InterviewTypeEconomics{
			Sessions:       sessions,
			TotalAICostUSD: fmt.Sprintf("%.4f", totalCost),
			AvgAICostUSD:   fmt.Sprintf("%.4f", avg),
			UnpricedCalls:  unpriced,
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}

	var nonIntCost float64
	if err := r.pool.QueryRow(ctx, `
		SELECT
			COALESCE(SUM(cost_usd), 0)::float8,
			COUNT(*) FILTER (WHERE cost_usd IS NULL)::bigint
		FROM public.ai_usage_calls
		WHERE interview_id IS NULL AND sent_at >= $1
	`, since).Scan(&nonIntCost, &out.NonInterviewUnpricedCalls); err != nil {
		return out, apperror.Wrap(apperror.CodeInternal, "could not read non-interview AI cost", err)
	}
	out.NonInterviewAICostUSD = fmt.Sprintf("%.4f", nonIntCost)

	// 2. By plan_tier x role.
	tierRows, err := r.pool.Query(ctx, `
		WITH ai_by_user AS (
			SELECT
				billed_user_id AS user_id,
				COALESCE(SUM(cost_usd), 0)::float8 AS cost_usd,
				COUNT(*) FILTER (WHERE cost_usd IS NULL)::bigint AS unpriced_calls
			FROM public.ai_usage_calls
			WHERE billed_user_id IS NOT NULL AND sent_at >= $1
			GROUP BY billed_user_id
		),
		coins_by_user AS (
			SELECT "from"::uuid AS user_id, COALESCE(SUM(amount), 0)::bigint AS coins_spent
			FROM public.transactions
			WHERE status = 'success' AND currency = 'COIN' AND created_at >= $1
			  AND "from" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
			GROUP BY "from"::uuid
		),
		active_users AS (
			SELECT user_id FROM ai_by_user
			UNION
			SELECT user_id FROM coins_by_user
		)
		SELECT
			COALESCE(uc.plan_tier, 'standard') AS plan_tier,
			COALESCE(u.role, 'candidate')::text AS role,
			COUNT(DISTINCT au.user_id)::bigint AS active_accounts,
			COALESCE(SUM(COALESCE(cb.coins_spent, 0)), 0)::bigint AS coins_spent,
			COALESCE(SUM(COALESCE(ab.cost_usd, 0)), 0)::float8 AS total_cost,
			COALESCE(SUM(COALESCE(ab.unpriced_calls, 0)), 0)::bigint AS unpriced_calls
		FROM active_users au
		JOIN public.users u ON u.id = au.user_id
		LEFT JOIN public.user_configs uc ON uc.user_id = u.id
		LEFT JOIN ai_by_user ab ON ab.user_id = u.id
		LEFT JOIN coins_by_user cb ON cb.user_id = u.id
		GROUP BY 1, 2
		ORDER BY total_cost DESC
	`, since)
	if err != nil {
		return out, apperror.Wrap(apperror.CodeInternal, "could not read plan tier economics", err)
	}
	defer tierRows.Close()
	for tierRows.Next() {
		var item domain.PlanTierEconomics
		var totalCost float64
		if err := tierRows.Scan(&item.PlanTier, &item.Role, &item.ActiveAccounts, &item.CoinsSpent, &totalCost, &item.UnpricedCalls); err != nil {
			return out, err
		}
		item.TotalAICostUSD = fmt.Sprintf("%.4f", totalCost)
		if item.CoinsSpent > 0 {
			v := fmt.Sprintf("%.4f", totalCost/float64(item.CoinsSpent)*100.0)
			item.USDPer100Coins = &v
		}
		out.ByPlanTier = append(out.ByPlanTier, item)
	}
	if err := tierRows.Err(); err != nil {
		return out, err
	}

	// 3. Top 10 high-cost / low-efficiency accounts (guardrail: total_cost >= $0.05).
	acctRows, err := r.pool.Query(ctx, `
		WITH ai_by_user AS (
			SELECT billed_user_id AS user_id, COALESCE(SUM(cost_usd), 0)::float8 AS cost_usd
			FROM public.ai_usage_calls
			WHERE billed_user_id IS NOT NULL AND sent_at >= $1
			GROUP BY billed_user_id
			HAVING COALESCE(SUM(cost_usd), 0) >= 0.05
		),
		coins_by_user AS (
			SELECT "from"::uuid AS user_id, COALESCE(SUM(amount), 0)::bigint AS coins_spent
			FROM public.transactions
			WHERE status = 'success' AND currency = 'COIN' AND created_at >= $1
			  AND "from" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
			GROUP BY "from"::uuid
		)
		SELECT
			u.id,
			COALESCE(u.name, ''),
			u.email,
			COALESCE(u.role, 'candidate')::text,
			COALESCE(uc.plan_tier, 'standard'),
			ab.cost_usd,
			COALESCE(cb.coins_spent, 0)::bigint
		FROM ai_by_user ab
		JOIN public.users u ON u.id = ab.user_id
		LEFT JOIN public.user_configs uc ON uc.user_id = u.id
		LEFT JOIN coins_by_user cb ON cb.user_id = u.id
		ORDER BY (CASE WHEN COALESCE(cb.coins_spent, 0) = 0 THEN 1 ELSE 0 END) DESC, ab.cost_usd DESC
		LIMIT 10
	`, since)
	if err != nil {
		return out, apperror.Wrap(apperror.CodeInternal, "could not read inefficient accounts", err)
	}
	defer acctRows.Close()
	for acctRows.Next() {
		var a domain.InefficientAccount
		var totalCost float64
		if err := acctRows.Scan(&a.UserID, &a.Name, &a.Email, &a.Role, &a.PlanTier, &totalCost, &a.CoinsSpent); err != nil {
			return out, err
		}
		a.TotalAICostUSD = fmt.Sprintf("%.4f", totalCost)
		if a.CoinsSpent > 0 {
			v := fmt.Sprintf("%.4f", totalCost/float64(a.CoinsSpent)*100.0)
			a.USDPer100Coins = &v
		}
		out.TopInefficient = append(out.TopInefficient, a)
	}
	return out, acctRows.Err()
}

// AdminAnomaliesData checks 5 deterministic operational anomaly conditions across recent data.
func (r *Repository) AdminAnomaliesData(ctx context.Context, now time.Time) ([]domain.OperationalAnomaly, error) {
	anomalies := []domain.OperationalAnomaly{}

	// 1. AI cost spike: 24h > 2.5x 7d daily avg AND >= $0.50.
	var cost24h, cost7d float64
	if err := r.pool.QueryRow(ctx, `
		SELECT
			COALESCE(SUM(cost_usd) FILTER (WHERE sent_at >= now() - interval '24 hours'), 0)::float8,
			COALESCE(SUM(cost_usd) FILTER (WHERE sent_at >= now() - interval '7 days'), 0)::float8
		FROM public.ai_usage_calls
	`).Scan(&cost24h, &cost7d); err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not check ai cost spike", err)
	}
	avgDaily7d := cost7d / 7.0
	if cost24h >= 0.50 && avgDaily7d > 0 && cost24h > avgDaily7d*2.5 {
		anomalies = append(anomalies, domain.OperationalAnomaly{
			Code:       "ai_cost_spike",
			Severity:   "critical",
			DetectedAt: now,
			Params: map[string]any{
				"cost_24h_usd":     fmt.Sprintf("%.2f", cost24h),
				"daily_avg_7d_usd": fmt.Sprintf("%.2f", avgDaily7d),
				"multiplier":       fmt.Sprintf("%.1f", cost24h/avgDaily7d),
			},
			LinkPath: "/admin/ai-costs",
		})
	}

	// 2. Evaluation failure cluster: >= 3 failed evaluations in last 24h.
	var evalFailed24h, evalTotal24h int64
	if err := r.pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE evaluation_status = 'failed')::bigint,
			COUNT(*)::bigint
		FROM public.interviews
		WHERE completed_at >= now() - interval '24 hours'
	`).Scan(&evalFailed24h, &evalTotal24h); err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not check evaluation failures", err)
	}
	if evalFailed24h >= 3 {
		rate := 0.0
		if evalTotal24h > 0 {
			rate = float64(evalFailed24h) / float64(evalTotal24h)
		}
		anomalies = append(anomalies, domain.OperationalAnomaly{
			Code:       "evaluation_failure_cluster",
			Severity:   "critical",
			DetectedAt: now,
			Params: map[string]any{
				"failed_count": evalFailed24h,
				"total_count":  evalTotal24h,
				"failure_rate": rate,
			},
			LinkPath: "/admin/interviews",
		})
	}

	// 3. Injection surge: >= 3 injection_flagged interviews in 24h.
	var injCount, injAccounts int64
	if err := r.pool.QueryRow(ctx, `
		SELECT
			COUNT(*)::bigint,
			COUNT(DISTINCT COALESCE(rp.candidate_id, a.candidate_id))::bigint
		FROM public.interviews i
		LEFT JOIN public.role_profiles rp ON rp.id = i.role_profile_id
		LEFT JOIN public.applications a ON a.id = i.application_id
		WHERE i.injection_flagged = true AND i.completed_at >= now() - interval '24 hours'
	`).Scan(&injCount, &injAccounts); err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not check injection surge", err)
	}
	if injCount >= 3 {
		anomalies = append(anomalies, domain.OperationalAnomaly{
			Code:       "injection_surge",
			Severity:   "warning",
			DetectedAt: now,
			Params: map[string]any{
				"flagged_count":     injCount,
				"distinct_accounts": injAccounts,
			},
			LinkPath: "/admin/interviews",
		})
	}

	// 4. Posting friction spike: open postings with n >= 5 in 7d and >= 40% timed_out/stopped_early.
	pRows, err := r.pool.Query(ctx, `
		SELECT
			jp.id,
			jp.title,
			COUNT(*)::int AS sample_count,
			COUNT(*) FILTER (WHERE i.end_reason IN ('timed_out', 'stopped_early'))::int AS friction_count
		FROM public.job_postings jp
		JOIN public.applications a ON a.job_posting_id = jp.id
		JOIN public.interviews i ON i.application_id = a.id
		WHERE jp.status = 'open'
		  AND i.completed_at >= now() - interval '7 days'
		GROUP BY jp.id, jp.title
		HAVING COUNT(*) >= 5
		   AND (COUNT(*) FILTER (WHERE i.end_reason IN ('timed_out', 'stopped_early'))::float8 / COUNT(*)::float8) >= 0.40
		ORDER BY friction_count DESC
		LIMIT 5
	`)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not check posting friction", err)
	}
	defer pRows.Close()
	for pRows.Next() {
		var pID uuid.UUID
		var title string
		var sample, friction int32
		if err := pRows.Scan(&pID, &title, &sample, &friction); err != nil {
			return nil, err
		}
		anomalies = append(anomalies, domain.OperationalAnomaly{
			Code:       "posting_friction_spike",
			Severity:   "warning",
			DetectedAt: now,
			Params: map[string]any{
				"posting_id":    pID.String(),
				"posting_title": title,
				"sample_count":  sample,
				"friction_rate": float64(friction) / float64(sample),
			},
			LinkPath: fmt.Sprintf("/admin/job-postings/%s", pID.String()),
		})
	}
	if err := pRows.Err(); err != nil {
		return nil, err
	}

	// 5. Quota ceiling cluster: >= 3 accounts at >= 90% of daily_ai_actions_limit today.
	var nearCeiling int64
	if err := r.pool.QueryRow(ctx, `
		WITH sys AS (
			SELECT daily_ai_actions_limit FROM public.business_settings ORDER BY version DESC LIMIT 1
		)
		SELECT COUNT(*)::bigint
		FROM public.llm_usage lu
		LEFT JOIN public.user_configs uc ON uc.user_id = lu.user_id
		WHERE lu.day = CURRENT_DATE
		  AND lu.calls >= CEIL(COALESCE(uc.daily_ai_actions_limit, (SELECT daily_ai_actions_limit FROM sys), 100) * 0.9)
	`).Scan(&nearCeiling); err != nil {
		return nil, apperror.Wrap(apperror.CodeInternal, "could not check quota ceiling cluster", err)
	}
	if nearCeiling >= 3 {
		anomalies = append(anomalies, domain.OperationalAnomaly{
			Code:       "quota_ceiling_cluster",
			Severity:   "warning",
			DetectedAt: now,
			Params: map[string]any{
				"account_count": nearCeiling,
			},
			LinkPath: "/admin/users",
		})
	}

	return anomalies, nil
}

// AdminVoiceHealthData aggregates platform-wide STT/TTS reliability and per-voice repeat rates.
func (r *Repository) AdminVoiceHealthData(ctx context.Context, windowDays int) (domain.AdminVoiceHealth, error) {
	since := time.Now().UTC().AddDate(0, 0, -windowDays)
	out := domain.AdminVoiceHealth{
		WindowDays: windowDays,
		ByVoice:    []domain.VoiceCatalogHealth{},
	}

	err := r.pool.QueryRow(ctx, `
		WITH recent_turns AS (
			SELECT tt.*
			FROM public.turn_telemetry tt
			WHERE tt.created_at >= $1
		),
		recent_questions AS (
			SELECT iq.stt_failed_at
			FROM public.interview_questions iq
			JOIN public.interviews i ON i.id = iq.interview_id
			WHERE i.started_at >= $1
		)
		SELECT
			(SELECT COUNT(*)::bigint FROM recent_turns),
			(SELECT COUNT(*)::bigint FROM recent_turns WHERE input_mode = 'voice'),
			COALESCE((SELECT AVG(CASE WHEN stt_failed_at IS NOT NULL THEN 1.0 ELSE 0.0 END)::float8 FROM recent_questions), 0),
			COALESCE((SELECT AVG(CASE WHEN low_confidence THEN 1.0 ELSE 0.0 END)::float8 FROM recent_turns WHERE input_mode = 'voice'), 0),
			COALESCE((SELECT AVG(retake_count)::float8 FROM recent_turns WHERE input_mode = 'voice'), 0),
			COALESCE((SELECT AVG(CASE WHEN input_mode = 'text' THEN 1.0 ELSE 0.0 END)::float8 FROM recent_turns), 0),
			COALESCE((SELECT AVG(CASE WHEN had_reconnect THEN 1.0 ELSE 0.0 END)::float8 FROM recent_turns), 0),
			COALESCE((SELECT AVG(CASE WHEN nudge_count > 0 THEN 1.0 ELSE 0.0 END)::float8 FROM recent_turns WHERE input_mode = 'voice'), 0)
	`, since).Scan(
		&out.Overall.TotalTurns,
		&out.Overall.VoiceTurns,
		&out.Overall.STTFailureRate,
		&out.Overall.LowConfidenceRate,
		&out.Overall.AvgRetakeCount,
		&out.Overall.TextFallbackRate,
		&out.Overall.ReconnectRate,
		&out.Overall.NudgeRate,
	)
	if err != nil {
		return out, apperror.Wrap(apperror.CodeInternal, "could not read voice health overall", err)
	}

	rows, err := r.pool.Query(ctx, `
		SELECT
			v.id,
			v.name,
			COUNT(*)::bigint AS turn_count,
			COALESCE(AVG(CASE WHEN tt.repeat_count > 0 THEN 1.0 ELSE 0.0 END), 0)::float8 AS repeat_rate,
			COALESCE(AVG(CASE WHEN tt.low_confidence THEN 1.0 ELSE 0.0 END) FILTER (WHERE tt.input_mode = 'voice'), 0)::float8 AS low_conf_rate,
			COALESCE(AVG(tt.retake_count) FILTER (WHERE tt.input_mode = 'voice'), 0)::float8 AS avg_retakes,
			COALESCE(AVG(CASE WHEN tt.had_reconnect THEN 1.0 ELSE 0.0 END), 0)::float8 AS reconnect_rate
		FROM public.turn_telemetry tt
		JOIN public.interviews i ON i.id = tt.interview_id
		JOIN public.voices v ON v.id = i.voice_id
		WHERE tt.created_at >= $1
		GROUP BY v.id, v.name
		HAVING COUNT(*) >= 10
		ORDER BY repeat_rate DESC, turn_count DESC
		LIMIT 20
	`, since)
	if err != nil {
		return out, apperror.Wrap(apperror.CodeInternal, "could not read per-voice health", err)
	}
	defer rows.Close()
	for rows.Next() {
		var vh domain.VoiceCatalogHealth
		if err := rows.Scan(
			&vh.VoiceID, &vh.VoiceName, &vh.TurnCount,
			&vh.RepeatRate, &vh.LowConfidenceRate, &vh.AvgRetakeCount, &vh.ReconnectRate,
		); err != nil {
			return out, err
		}
		out.ByVoice = append(out.ByVoice, vh)
	}
	return out, rows.Err()
}
