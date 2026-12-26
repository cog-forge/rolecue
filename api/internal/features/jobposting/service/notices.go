package service

import (
	"context"
	"fmt"
	"html"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

// noticeLookupTimeout bounds the one read the review email needs, so a slow database never holds a submit.
const noticeLookupTimeout = 5 * time.Second

// MailDispatcher enqueues without waiting for the provider. The email Dispatcher satisfies it.
type MailDispatcher interface{ Dispatch(string, email.Message) }

// SubmissionRepository is the optional part of the Repository that says whether a submit really sent the
// posting to the Admin queue (a repeat does not) and reads what the review email needs. The Repository
// implementation provides it; the service asserts it at call time. Without it no review email is sent.
type SubmissionRepository interface {
	SubmitChanged(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) (bool, error)
	ResubmitChanged(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) (bool, error)
	SubmissionNotice(ctx context.Context, id uuid.UUID) (domain.SubmissionNotice, error)
}

type notices struct {
	dispatcher MailDispatcher
	origin     string
	templateID string
}

// SetNotices binds the dispatcher and the hosted template of the review email at startup. An empty template ID
// turns the email off. No email copy is rendered here.
func (s *Service) SetNotices(dispatcher MailDispatcher, origin, templateID string) error {
	if dispatcher == nil {
		return fmt.Errorf("job posting notice dispatcher is required")
	}
	if strings.TrimSpace(templateID) == "" {
		logger.FromContext(context.Background()).Warn("job posting notice disabled: no template configured", logger.Op("jobposting.notices"))
	}
	s.notices = &notices{dispatcher: dispatcher, origin: strings.TrimRight(origin, "/"), templateID: strings.TrimSpace(templateID)}
	return nil
}

// submitReporting runs a submit through the repository and reports whether it changed anything. A repository
// that cannot say reports false, so no email goes out.
func (s *Service) submitReporting(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string, resubmit bool) (bool, error) {
	if reporter, ok := s.repository.(SubmissionRepository); ok && s.notices != nil && s.notices.templateID != "" {
		if resubmit {
			return reporter.ResubmitChanged(ctx, recruiterID, id, policyVersion)
		}
		return reporter.SubmitChanged(ctx, recruiterID, id, policyVersion)
	}
	if resubmit {
		return false, s.repository.Resubmit(ctx, recruiterID, id, policyVersion)
	}
	return false, s.repository.Submit(ctx, recruiterID, id, policyVersion)
}

// notifyAdmins tells every Admin that a posting waits for review. It runs after the submit committed and never
// returns an error or panics: a failed lookup is logged and the submit stands.
func (s *Service) notifyAdmins(ctx context.Context, id uuid.UUID, action string) {
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("job posting notice panicked", logger.Op("jobposting.notify"), logger.Any("panic", r))
		}
	}()
	reporter, ok := s.repository.(SubmissionRepository)
	if !ok || s.notices == nil || s.notices.templateID == "" {
		return
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	notice, err := reporter.SubmissionNotice(lookupCtx, id)
	if err != nil {
		logger.FromContext(ctx).Warn("job posting notice lookup failed", logger.Op("jobposting.notify"), logger.Cause(err))
		return
	}
	variables := map[string]string{
		"POSTING_TITLE":  html.EscapeString(notice.Title),
		"RECRUITER_NAME": html.EscapeString(notice.RecruiterName),
		"REVIEW_URL":     html.EscapeString(s.notices.origin + "/admin/job-postings/" + id.String()),
		"ACTION":         action,
	}
	for _, address := range notice.AdminEmails {
		if address == "" {
			continue
		}
		s.notices.dispatcher.Dispatch("jobposting:"+id.String()+":"+action, email.Message{
			ID:       uuid.NewString(),
			To:       address,
			Template: &email.HostedTemplate{ID: s.notices.templateID, Variables: variables},
		})
	}
}
