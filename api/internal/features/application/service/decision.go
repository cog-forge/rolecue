package service

import (
	"context"
	"github.com/cog-forge/rolecue/api/internal/pkg/textsafe"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

// DecisionRepository is the persistence contract of the final decision. The Repository implementation
// provides it; the service asserts it at call time, as with the capacity and candidate contracts.
type DecisionRepository interface {
	DecideApplication(ctx context.Context, recruiterID, postingID, applicationID uuid.UUID, decision domain.Decision, reason *string) error
}

// Decide records the Recruiter's final decision on an interviewed Application (KAN-115). The gate is
// checked under the locks in the repository: the Application must be interviewed and now must be at or
// after the posting's latest interview deadline, or every interview of a posting with closed intake must
// be done. Approve ignores a reason, since only a rejection keeps
// one. It returns the Application Detail after the decision, so the client has the new state.
func (s *Service) Decide(ctx context.Context, recruiterID uuid.UUID, role string, postingID, applicationID uuid.UUID, decision domain.Decision, reason *string) (domain.Detail, error) {
	if role != recruiterRole {
		return domain.Detail{}, apperror.New(apperror.CodeForbidden, "only recruiters can decide applications")
	}
	if !domain.ValidDecision(decision) {
		return domain.Detail{}, apperror.New(apperror.CodeValidation, "decision must be approve or reject")
	}
	normalized, err := normalizeReason(reason)
	if err != nil {
		return domain.Detail{}, err
	}
	if decision == domain.DecisionApprove {
		normalized = nil
	} else if normalized == nil {
		// The Candidate is told the outcome and why.
		return domain.Detail{}, apperror.New(apperror.CodeValidation, "a reason is required to reject an application")
	} else if !textsafe.Meaningful(*normalized, textsafe.MinReasonRunes) {
		return domain.Detail{}, apperror.Invalid("the reason is too short to act on", apperror.Field("reason", apperror.ReasonTooShort))
	}
	repository, ok := s.repository.(DecisionRepository)
	if !ok {
		return domain.Detail{}, apperror.New(apperror.CodeInternal, "final decisions are not configured")
	}
	ctx, closes := domain.NewCloseLog(ctx)
	if err := repository.DecideApplication(ctx, recruiterID, postingID, applicationID, decision, normalized); err != nil {
		return domain.Detail{}, err
	}
	if s.cache != nil {
		s.cache.Bump(
			cache.NSApplicationsOwner(recruiterID),
			cache.NSApplicationsPosting(postingID),
			cache.NSPosting(postingID),
			cache.NSJobPostingOwner(recruiterID),
			cache.NSRecruiterOverview(recruiterID),
			cache.NSAdminOverview(),
		)
	}
	logger.FromContext(ctx).Info("application decided", logger.Op("application.decide"),
		zap.String("application_id", applicationID.String()), zap.String("posting_id", postingID.String()),
		zap.String("user_id", recruiterID.String()), zap.String("from_status", string(domain.StatusInterviewed)),
		zap.String("to_status", string(decision.Status())), zap.String("decision", string(decision)))
	event := noticeDecisionRejected
	if decision == domain.DecisionApprove {
		event = noticeDecisionApproved
	}
	s.notify(ctx, event, applicationID)
	s.notifyClosed(ctx, closes.Closed())
	return s.GetDetail(ctx, recruiterID, role, postingID, applicationID)
}
