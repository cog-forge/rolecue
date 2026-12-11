package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
)

// ModerationReviewer uses the configured evaluation LLM route to generate a concise pre-approval
// review summary for Administrators (checking consistency, technical correctness, and seniority fit).
type ModerationReviewer struct {
	adapter *TaskAdapter
}

func NewModerationReviewer(ctx context.Context, cfg *config.Config) (*ModerationReviewer, error) {
	adapter, err := NewTaskAdapter(ctx, cfg, config.TaskEvaluation)
	if err != nil {
		return nil, err
	}
	return &ModerationReviewer{adapter: adapter}, nil
}

func (r *ModerationReviewer) Review(ctx context.Context, posting domain.ReviewPosting) (domain.AIReviewSummary, error) {
	return Run(ctx, r.adapter.route, func(ctx context.Context, m model.BaseChatModel) (domain.AIReviewSummary, error) {
		messages := []*schema.Message{
			schema.SystemMessage(moderationReviewSystemPrompt),
			schema.UserMessage(buildModerationReviewPrompt(posting)),
		}
		reply, err := m.Generate(ctx, messages)
		if err != nil {
			return domain.AIReviewSummary{}, err
		}
		if reply == nil || strings.TrimSpace(reply.Content) == "" {
			return domain.AIReviewSummary{}, fmt.Errorf("empty moderation review response")
		}
		return parseModerationReviewJSON(reply.Content)
	})
}

const moderationReviewSystemPrompt = `You are a senior hiring quality reviewer assisting a platform Administrator who is moderating a Job Posting before it goes live to candidates.

Analyze the Job Posting dossier (title, seniority level, job description, confirmed requirements, evaluation weights, and interview questions with reference answers) across three dimensions:
1. consistency: Do the interview questions align with the JD, title, and confirmed requirements? Flag off-topic or missing core skills.
2. correctness: Are the questions and reference answers technically accurate, clear, well-formed, and free of ambiguity or policy/bias issues?
3. level_alignment: Do the difficulty and depth of the questions match the stated seniority level (e.g., intern/fresher vs junior vs mid vs senior)?

Return ONLY valid JSON matching this exact schema (no markdown fences, no extra prose):
{
  "recommendation": "approve_recommended" | "needs_review" | "reject_recommended",
  "summary": "2-3 concise sentences giving the admin an executive overview before deciding.",
  "consistency": { "status": "pass" | "warn" | "fail", "summary": "1-2 sentences" },
  "correctness": { "status": "pass" | "warn" | "fail", "summary": "1-2 sentences" },
  "level_alignment": { "status": "pass" | "warn" | "fail", "summary": "1-2 sentences" },
  "strengths": ["up to 3 short bullet points"],
  "concerns": ["up to 4 specific actionable concerns, or empty array if none"]
}`

func buildModerationReviewPrompt(p domain.ReviewPosting) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Title: %s\n", p.Title)
	fmt.Fprintf(&b, "Seniority Level: %s\n", p.SeniorityLevel)
	if p.CompanyName != nil && strings.TrimSpace(*p.CompanyName) != "" {
		fmt.Fprintf(&b, "Company: %s\n", *p.CompanyName)
	}
	if p.InterviewDuration != nil {
		fmt.Fprintf(&b, "Interview Duration: %d minutes\n", *p.InterviewDuration)
	}
	if strings.TrimSpace(p.RefinementNote) != "" {
		fmt.Fprintf(&b, "Recruiter Guidance Note: %s\n", p.RefinementNote)
	}
	if p.IsResubmission && p.LastRejectReason != nil && strings.TrimSpace(*p.LastRejectReason) != "" {
		fmt.Fprintf(&b, "\nIMPORTANT — RESUBMISSION (Submission #%d):\nPrevious Admin Rejection Reason: %s\nVerify whether the recruiter has fixed the previous rejection concern(s) and explicitly note this in your summary and concerns.\n",
			p.SubmissionCount, strings.TrimSpace(*p.LastRejectReason))
	}
	if len(p.Requirements) > 0 {
		b.WriteString("\nConfirmed Requirements:\n")
		for _, req := range p.Requirements {
			fmt.Fprintf(&b, "- %s (%s, %s)\n", req.Name, req.Target, req.Type)
		}
	}
	if p.Evaluation != nil && len(p.Evaluation.Weights) > 0 {
		b.WriteString("\nEvaluation Weights:\n")
		for _, w := range p.Evaluation.Weights {
			fmt.Fprintf(&b, "- %s: %.2f%%\n", w.Name, w.Percentage)
		}
	}
	if p.RawText != nil && strings.TrimSpace(*p.RawText) != "" {
		jd := strings.TrimSpace(*p.RawText)
		if len(jd) > 3500 {
			jd = jd[:3500] + "\n...[truncated]"
		}
		fmt.Fprintf(&b, "\nJob Description Excerpt:\n%s\n", jd)
	}
	fmt.Fprintf(&b, "\nInterview Questions (%d total, %d incomplete grading):\n", p.CoreQuestionCount, p.GradingIncompleteCount)
	limit := len(p.Questions)
	if limit > 40 {
		limit = 40
	}
	for i := 0; i < limit; i++ {
		q := p.Questions[i]
		fmt.Fprintf(&b, "%d. %s\n", i+1, strings.TrimSpace(q.Content))
		if q.ExpectedAnswer != nil && strings.TrimSpace(*q.ExpectedAnswer) != "" {
			ans := strings.TrimSpace(*q.ExpectedAnswer)
			if len(ans) > 280 {
				ans = ans[:280] + "..."
			}
			fmt.Fprintf(&b, "   Reference answer: %s\n", ans)
		} else {
			b.WriteString("   Reference answer: [MISSING]\n")
		}
		if q.AdminComment != nil && strings.TrimSpace(*q.AdminComment) != "" {
			fmt.Fprintf(&b, "   Admin note on this question: %s\n", strings.TrimSpace(*q.AdminComment))
		}
	}
	if len(p.Questions) > limit {
		fmt.Fprintf(&b, "...and %d more questions.\n", len(p.Questions)-limit)
	}
	return b.String()
}

func parseModerationReviewJSON(raw string) (domain.AIReviewSummary, error) {
	cleaned := strings.TrimSpace(raw)
	if strings.HasPrefix(cleaned, "```") {
		if idx := strings.Index(cleaned, "\n"); idx >= 0 {
			cleaned = cleaned[idx+1:]
		}
		cleaned = strings.TrimSuffix(strings.TrimSpace(cleaned), "```")
		cleaned = strings.TrimSpace(cleaned)
	}
	if start := strings.Index(cleaned, "{"); start >= 0 {
		if end := strings.LastIndex(cleaned, "}"); end > start {
			cleaned = cleaned[start : end+1]
		}
	}
	var out domain.AIReviewSummary
	if err := json.Unmarshal([]byte(cleaned), &out); err != nil {
		return domain.AIReviewSummary{}, fmt.Errorf("invalid moderation review JSON: %w", err)
	}
	switch out.Recommendation {
	case "approve_recommended", "needs_review", "reject_recommended":
	default:
		out.Recommendation = "needs_review"
	}
	normalizeDim := func(d *domain.AIReviewDimension) {
		switch d.Status {
		case "pass", "warn", "fail":
		default:
			d.Status = "warn"
		}
		d.Summary = strings.TrimSpace(d.Summary)
	}
	normalizeDim(&out.Consistency)
	normalizeDim(&out.Correctness)
	normalizeDim(&out.LevelAlignment)
	out.Summary = strings.TrimSpace(out.Summary)
	if out.Summary == "" {
		return domain.AIReviewSummary{}, fmt.Errorf("missing moderation review summary")
	}
	if out.Strengths == nil {
		out.Strengths = []string{}
	}
	if out.Concerns == nil {
		out.Concerns = []string{}
	}
	return out, nil
}
