package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/features/analytics/domain"
	"github.com/cog-forge/rolecue/api/internal/features/analytics/repository"
	"github.com/google/uuid"
)

// ReusableBankAnalytics computes anonymized empirical calibration tags for a Recruiter's active question bank.
func (s *Service) ReusableBankAnalytics(ctx context.Context, recruiterID uuid.UUID) (domain.ReusableBankAnalytics, error) {
	raw, err := s.store.ReusableBankCalibrationRaw(ctx, recruiterID)
	if err != nil {
		return domain.ReusableBankAnalytics{}, err
	}
	out := domain.ReusableBankAnalytics{
		Summary: domain.ReusableBankCalibrationSummary{
			TotalActive: int32(len(raw)),
		},
		Items: make([]domain.ReusableQuestionCalibration, 0, len(raw)),
	}
	for _, r := range raw {
		item := calibrateReusableQuestion(r)
		if item.Status == "ready" {
			out.Summary.WithDataCount++
			if len(item.CalibrationTags) > 0 && item.CalibrationTags[0] != "calibrated" {
				out.Summary.NeedsAttentionCount++
			}
		}
		out.Items = append(out.Items, item)
	}
	return out, nil
}

func calibrateReusableQuestion(r repository.ReusableQuestionRaw) domain.ReusableQuestionCalibration {
	effectiveCandidates := r.CandidateCount
	if effectiveCandidates == 0 && r.SampleCount > 0 {
		effectiveCandidates = r.SampleCount
	}
	item := domain.ReusableQuestionCalibration{
		ReusableQuestionID: r.ReusableQuestionID,
		Difficulty:         r.Difficulty,
		SampleCount:        effectiveCandidates,
		Status:             "insufficient_data",
		CalibrationTags:    []string{},
	}
	if effectiveCandidates < domain.RecruiterMinSampleSize {
		return item
	}
	item.Status = "ready"
	if r.ScoredCandidateCount >= domain.RecruiterMinSampleSize {
		item.AvgScore = r.AvgScore
		item.ScoreStddev = r.ScoreStddev
	}
	skip := r.SkipRate
	fu := r.AvgFollowUps
	item.SkipRate = &skip
	item.AvgFollowUps = &fu
	if r.RepeatCandidateCount >= domain.RecruiterMinSampleSize && r.RepeatRate != nil {
		rep := *r.RepeatRate
		item.RepeatRate = &rep
	}
	if r.ThinkingCandidateCount >= domain.RecruiterMinSampleSize {
		item.P50ThinkingMs = r.P50ThinkingMs
	}

	var tags []string
	if (item.AvgScore != nil && *item.AvgScore < 35) ||
		(r.Difficulty != "hard" && ((item.AvgScore != nil && *item.AvgScore < 45) || r.SkipRate >= 0.35)) {
		tags = append(tags, "too_hard")
	}
	if r.Difficulty != "easy" && item.AvgScore != nil && *item.AvgScore > 88 && r.SkipRate < 0.05 {
		tags = append(tags, "too_easy")
	}
	if item.RepeatRate != nil && *item.RepeatRate >= 0.30 {
		tags = append(tags, "unclear_wording")
	}
	if r.ScoredCandidateCount >= 15 && item.ScoreStddev != nil && *item.ScoreStddev < 8.0 {
		tags = append(tags, "low_discrimination")
	}
	if len(tags) == 0 {
		tags = []string{"calibrated"}
	}
	item.CalibrationTags = tags
	return item
}

func (s *Service) AdminUnitEconomics(ctx context.Context, windowDays int) (domain.AdminUnitEconomics, error) {
	return s.store.AdminUnitEconomicsData(ctx, clampWindowDays(windowDays))
}

func (s *Service) AdminAnomalies(ctx context.Context) (domain.AdminAnomalyFeed, error) {
	now := s.now()
	anomalies, err := s.store.AdminAnomaliesData(ctx, now)
	if err != nil {
		return domain.AdminAnomalyFeed{}, err
	}
	return domain.AdminAnomalyFeed{
		GeneratedAt: now,
		Anomalies:   nonNilSlice(anomalies),
	}, nil
}

func (s *Service) AdminVoiceHealth(ctx context.Context, windowDays int) (domain.AdminVoiceHealth, error) {
	return s.store.AdminVoiceHealthData(ctx, clampWindowDays(windowDays))
}
