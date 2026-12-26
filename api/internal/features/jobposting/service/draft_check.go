package service

import (
	"context"

	"go.uber.org/zap"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// DraftReviewer is the AI that reads a draft. language, "vi" or "en", is what its remarks are written in.
type DraftReviewer interface {
	CheckDraft(ctx context.Context, draft domain.Draft, language string) ([]domain.DraftIssue, error)
}

// DraftChecks reports what looks wrong in a posting before it is saved and its questions are generated: input
// that makes poor questions, or that an Admin would reject later. It only advises and stores nothing.
type DraftChecks struct {
	reviewer DraftReviewer
}

// NewDraftChecks accepts a nil reviewer: every check then answers that the AI is not available.
func NewDraftChecks(reviewer DraftReviewer) *DraftChecks { return &DraftChecks{reviewer: reviewer} }

// Check refuses a draft the save would refuse too, with the same errors, so the AI only reads usable input.
func (d *DraftChecks) Check(ctx context.Context, role string, draft domain.Draft, language string) (domain.DraftCheck, error) {
	if err := requireRecruiter(role); err != nil {
		return domain.DraftCheck{}, err
	}
	draft, err := validateDraft(draft)
	if err != nil {
		return domain.DraftCheck{}, err
	}
	if d.reviewer == nil {
		return domain.DraftCheck{}, apperror.New(apperror.CodeDraftCheckUnavailable, "the AI check is not available")
	}
	ctx, cancel := context.WithTimeout(ctx, domain.DraftCheckTimeout)
	defer cancel()
	done := logger.Start(ctx, "jobposting.check_draft")
	issues, err := d.reviewer.CheckDraft(ctx, draft, language)
	if err != nil {
		done(err)
		return domain.DraftCheck{}, apperror.Wrap(apperror.CodeDraftCheckUnavailable, "the AI check failed", err)
	}
	done(nil, zap.Int("count", len(issues)))
	return domain.DraftCheck{Issues: append([]domain.DraftIssue{}, issues...)}, nil
}

func validateDraft(in domain.Draft) (domain.Draft, error) {
	var err error
	if in.Title, err = requiredText(in.Title, apperror.FieldIssue{Field: "title"}, maxTitleLength); err != nil {
		return in, err
	}
	if !levelShapeOK(in.SeniorityLevel) {
		return in, refuse(seniorityMessage, apperror.Field("seniority_level", apperror.ReasonInvalid))
	}
	if in.Requirements, err = checkRequirements(in.Requirements); err != nil {
		return in, err
	}
	if in.RefinementNote, err = refinementNote(in.RefinementNote); err != nil {
		return in, err
	}
	if in.Location, err = optionalText(in.Location, "location"); err != nil {
		return in, err
	}
	if in.EmploymentType, err = optionalText(in.EmploymentType, "employment_type"); err != nil {
		return in, err
	}
	if in.SalaryCurrency != "" {
		if err := checkCurrency(in.SalaryCurrency); err != nil {
			return in, err
		}
	}
	return in, checkText(in.RawText)
}
