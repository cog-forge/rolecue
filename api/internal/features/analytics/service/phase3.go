package service

import (
	"context"
	"fmt"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/google/uuid"
)

func computeFollowUpRecovery(raw repository.FollowUpRecoveryRaw) *domain.FollowUpRecovery {
	if raw.FollowUpQuestionCount == 0 {
		return nil
	}
	rate := float64(raw.RecoveredCount) / float64(raw.FollowUpQuestionCount)
	diag := "insufficient_data"
	if raw.FollowUpQuestionCount >= 3 {
		switch {
		case rate >= 0.65:
			diag = "structuring_gap"
		case rate < 0.40:
			diag = "depth_gap"
		default:
			diag = "balanced"
		}
	}
	return &domain.FollowUpRecovery{
		FollowUpQuestionCount: raw.FollowUpQuestionCount,
		RecoveredCount:        raw.RecoveredCount,
		RecoveryRate:          rate,
		Diagnosis:             diag,
	}
}

// JobPostingPreFlight evaluates deterministic moderation readiness & JD requirement inflation before submission.
func (s *Service) JobPostingPreFlight(ctx context.Context, postingID, recruiterID uuid.UUID) (domain.PreFlightReadiness, error) {
	raw, err := s.store.JobPostingPreFlightRaw(ctx, postingID, recruiterID)
	if err != nil {
		return domain.PreFlightReadiness{}, err
	}
	return evaluatePreFlight(raw), nil
}

func evaluatePreFlight(raw repository.PreFlightRaw) domain.PreFlightReadiness {
	maxReq := recommendedMaxRequiredSkills(raw.SeniorityLevel)
	checks := []domain.PreFlightCheck{}
	score := int32(100)
	hasFail := false

	// 1. Question Bank grading completeness (rubric + expected_answer).
	if raw.TotalQuestionCount == 0 {
		hasFail = true
		score -= 40
		checks = append(checks, domain.PreFlightCheck{
			Code:   "question_bank_empty",
			Status: "fail",
			Title:  "Question bank is empty",
			Detail: "Generate or import core questions before submitting for Admin review.",
		})
	} else if raw.IncompleteGrading > 0 {
		hasFail = true
		score -= 30
		checks = append(checks, domain.PreFlightCheck{
			Code:   "incomplete_grading",
			Status: "fail",
			Title:  fmt.Sprintf("%d question(s) missing rubric or expected answer", raw.IncompleteGrading),
			Detail: "Every core question must have a scoring rubric and expected answer to pass moderation.",
			Params: map[string]any{"count": raw.IncompleteGrading},
		})
	} else {
		checks = append(checks, domain.PreFlightCheck{
			Code:   "grading_complete",
			Status: "pass",
			Title:  fmt.Sprintf("All %d questions have rubrics & expected answers", raw.TotalQuestionCount),
			Detail: "Grading configuration is complete.",
			Params: map[string]any{"count": raw.TotalQuestionCount},
		})
	}

	// 2. Unresolved Admin comments from prior rejection.
	if raw.UnresolvedComments > 0 {
		score -= 20
		checks = append(checks, domain.PreFlightCheck{
			Code:   "admin_comments_present",
			Status: "warn",
			Title:  fmt.Sprintf("%d question(s) have Admin review comments", raw.UnresolvedComments),
			Detail: "Review and address Admin feedback before resubmitting to avoid another rejection.",
			Params: map[string]any{"count": raw.UnresolvedComments},
		})
	}

	// 3. JD Requirement Inflation Detector (Zero Cold-Start!).
	if raw.RequiredSkillCount > maxReq {
		score -= 15
		checks = append(checks, domain.PreFlightCheck{
			Code:   "jd_requirement_inflation",
			Status: "warn",
			Title:  fmt.Sprintf("JD lists %d required skills (recommended ≤ %d for %s)", raw.RequiredSkillCount, maxReq, raw.SeniorityLevel),
			Detail: "Too many mandatory requirements reduce qualified applications. Consider moving nice-to-have skills to Preferred.",
			Params: map[string]any{"count": raw.RequiredSkillCount, "max": maxReq, "level": raw.SeniorityLevel},
		})
	} else {
		checks = append(checks, domain.PreFlightCheck{
			Code:   "jd_requirements_balanced",
			Status: "pass",
			Title:  fmt.Sprintf("Required skills (%d) match %s norms", raw.RequiredSkillCount, raw.SeniorityLevel),
			Detail: "Mandatory requirements are well-scoped for this seniority level.",
			Params: map[string]any{"count": raw.RequiredSkillCount, "level": raw.SeniorityLevel},
		})
	}

	// 4. Difficulty diversity check.
	if raw.TotalQuestionCount >= 3 && raw.DistinctDifficulty < 2 {
		score -= 10
		checks = append(checks, domain.PreFlightCheck{
			Code:   "single_difficulty",
			Status: "warn",
			Title:  "All questions share the same difficulty",
			Detail: "Mixing easy, medium, and hard questions improves candidate differentiation.",
		})
	}

	// 5. Time budget sanity (at least 2.5 minutes per target question).
	if raw.InterviewDuration != nil && raw.TargetQuestionCount != nil && *raw.TargetQuestionCount > 0 {
		minPerQ := float64(*raw.InterviewDuration) / float64(*raw.TargetQuestionCount)
		if minPerQ < 2.5 {
			score -= 10
			checks = append(checks, domain.PreFlightCheck{
				Code:   "tight_time_budget",
				Status: "warn",
				Title:  fmt.Sprintf("Tight pacing: %.1f min per question", minPerQ),
				Detail: "Allocating under 2.5 minutes per core question increases timeout rates. Consider increasing interview duration.",
				Params: map[string]any{"minutes": minPerQ},
			})
		}
	}

	// 6. Salary range, which a posting needs to be submitted.
	if raw.SalaryMin == nil || raw.SalaryMax == nil {
		hasFail = true
		score -= 30
		checks = append(checks, domain.PreFlightCheck{
			Code:   "missing_salary_range",
			Status: "fail",
			Title:  "No complete salary range",
			Detail: "A posting needs a minimum and a maximum salary before it can be submitted.",
		})
	}

	if score < 0 {
		score = 0
	}
	return domain.PreFlightReadiness{
		JobPostingID:           raw.JobPostingID,
		ReadinessScore:         score,
		ReadyToSubmit:          !hasFail && raw.UnresolvedComments == 0 && score >= 70,
		SubmissionCount:        raw.SubmissionCount,
		LastRejectReason:       raw.LastRejectReason,
		SeniorityLevel:         raw.SeniorityLevel,
		RequiredSkillCount:     raw.RequiredSkillCount,
		RecommendedMaxRequired: maxReq,
		Checks:                 checks,
	}
}

func recommendedMaxRequiredSkills(level string) int32 {
	l := strings.ToLower(level)
	switch {
	case strings.Contains(l, "intern"), strings.Contains(l, "fresher"):
		return 6
	case strings.Contains(l, "junior"):
		return 8
	case strings.Contains(l, "senior"), strings.Contains(l, "lead"), strings.Contains(l, "principal"), strings.Contains(l, "staff"):
		return 12
	default:
		return 10
	}
}

// ApplicationVideoTimeline aligns video analysis observation events onto core interview question chapters.
// Enforces fail-closed recruiter_access_audit logging ('video_analysis_view') whenever completed analysis is returned.
func (s *Service) ApplicationVideoTimeline(ctx context.Context, postingID, applicationID, recruiterID uuid.UUID) (domain.VideoQuestionTimeline, error) {
	raw, err := s.store.ApplicationVideoTimelineData(ctx, postingID, applicationID, recruiterID)
	if err != nil {
		return domain.VideoQuestionTimeline{}, err
	}
	if raw.AnalysisStatus == "succeeded" {
		if err := s.store.RecordVideoAnalysisAccess(ctx, recruiterID, raw.ApplicationID, raw.InterviewID); err != nil {
			return domain.VideoQuestionTimeline{}, err
		}
	} else {
		raw.Summary = nil
		raw.Events = nil
	}
	return buildVideoTimeline(raw), nil
}

func buildVideoTimeline(raw repository.VideoTimelineRaw) domain.VideoQuestionTimeline {
	base := raw.StartedAt
	clockExact := false
	if raw.RecordingStartedAt != nil {
		base = *raw.RecordingStartedAt
		clockExact = true
	}

	chapters := make([]domain.VideoTimelineChapter, 0, len(raw.Questions))
	for i, q := range raw.Questions {
		startMs := int64(0)
		if q.AskedAt != nil {
			diff := q.AskedAt.Sub(base).Milliseconds()
			if diff > 0 {
				startMs = diff
			}
		}
		var endMs *int64
		if i+1 < len(raw.Questions) && raw.Questions[i+1].AskedAt != nil {
			nextDiff := raw.Questions[i+1].AskedAt.Sub(base).Milliseconds()
			if nextDiff >= startMs {
				endMs = &nextDiff
			}
		} else if raw.CompletedAt != nil {
			compDiff := raw.CompletedAt.Sub(base).Milliseconds()
			if compDiff >= startMs {
				endMs = &compDiff
			}
		}
		chapters = append(chapters, domain.VideoTimelineChapter{
			QuestionNumber: q.Position,
			CoreQuestionID: q.CoreQuestionID,
			QuestionText:   q.QuestionText,
			Difficulty:     q.Difficulty,
			Score:          q.Score,
			StartMs:        startMs,
			EndMs:          endMs,
			Events:         []domain.VideoTimelineEvent{},
		})
	}

	unaligned := []domain.VideoTimelineEvent{}
	for _, ev := range raw.Events {
		if ev.StartMs == nil {
			unaligned = append(unaligned, ev)
			continue
		}
		matched := false
		for i := range chapters {
			ch := &chapters[i]
			inStart := *ev.StartMs >= ch.StartMs
			inEnd := ch.EndMs == nil || *ev.StartMs < *ch.EndMs
			if inStart && inEnd {
				ch.Events = append(ch.Events, ev)
				matched = true
				break
			}
		}
		if !matched {
			unaligned = append(unaligned, ev)
		}
	}

	return domain.VideoQuestionTimeline{
		ApplicationID:   raw.ApplicationID,
		InterviewID:     raw.InterviewID,
		ClockExact:      clockExact,
		AnalysisStatus:  raw.AnalysisStatus,
		Summary:         raw.Summary,
		Chapters:        chapters,
		UnalignedEvents: unaligned,
	}
}
