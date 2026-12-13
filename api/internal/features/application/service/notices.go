package service

import (
	"context"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

// noticeLookupTimeout bounds the one context read a notice needs, so a slow database never holds a
// decision open for long.
const noticeLookupTimeout = 5 * time.Second

// noticeDeadlineLayout is how a candidate reads the interview deadline, always in UTC.
const noticeDeadlineLayout = "2006-01-02 15:04 UTC"

// MailDispatcher enqueues without waiting for the provider. The email Dispatcher satisfies it.
type MailDispatcher interface{ Dispatch(string, email.Message) }

// NoticeTemplates names the provider-hosted template of each Application notice. An empty ID skips
// that notice.
type NoticeTemplates struct {
	Submitted, NewApplication, CVRejected, CVApproved, DecisionApproved, DecisionRejected, AutoRejected, IntakeClosed string
	// Interviewed tells the Recruiter a Candidate finished the interview, InterviewReminder reminds a Candidate of
	// the deadline, PostingClosed tells the Recruiter a posting closed for good.
	Interviewed, InterviewReminder, PostingClosed string
}

// NoticeRepository is the optional read of the people and posting a notice is about. The Repository
// implementation provides it; the service asserts it at call time.
type NoticeRepository interface {
	NoticeContexts(ctx context.Context, ids []uuid.UUID) ([]domain.NoticeContext, error)
}

// noticeEvent names one Application notice. It also forms the dispatch label.
type noticeEvent string

const (
	noticeSubmitted         noticeEvent = "submitted"
	noticeNewApplication    noticeEvent = "new_application"
	noticeCVRejected        noticeEvent = "cv_rejected"
	noticeCVApproved        noticeEvent = "cv_approved"
	noticeDecisionApproved  noticeEvent = "decision_approved"
	noticeDecisionRejected  noticeEvent = "decision_rejected"
	noticeAutoRejected      noticeEvent = "auto_rejected"
	noticeIntakeClosed      noticeEvent = "intake_closed"
	noticeInterviewed       noticeEvent = "interviewed"
	noticeInterviewReminder noticeEvent = "interview_reminder"
	noticePostingClosed     noticeEvent = "posting_closed"
)

type notices struct {
	dispatcher MailDispatcher
	origin     string
	templates  NoticeTemplates
}

// SetNotices binds the dispatcher and the hosted templates at startup. No email copy is rendered here.
func (s *Service) SetNotices(dispatcher MailDispatcher, origin string, t NoticeTemplates) error {
	if dispatcher == nil {
		return fmt.Errorf("application notice dispatcher is required")
	}
	for name, id := range map[string]string{"submitted": t.Submitted, "new_application": t.NewApplication, "cv_rejected": t.CVRejected,
		"cv_approved": t.CVApproved, "decision_approved": t.DecisionApproved, "decision_rejected": t.DecisionRejected, "auto_rejected": t.AutoRejected, "intake_closed": t.IntakeClosed,
		"interviewed": t.Interviewed, "interview_reminder": t.InterviewReminder, "posting_closed": t.PostingClosed} {
		if strings.TrimSpace(id) == "" {
			logger.FromContext(context.Background()).Warn("application notice disabled: no template configured", logger.Op("application.notices"), zap.String("event", name))
		}
	}
	s.notices = &notices{dispatcher: dispatcher, origin: strings.TrimRight(origin, "/"), templates: t}
	return nil
}

// template returns the hosted template ID of an event, or an empty string when it has none.
func (t NoticeTemplates) template(event noticeEvent) string {
	switch event {
	case noticeSubmitted:
		return t.Submitted
	case noticeNewApplication:
		return t.NewApplication
	case noticeCVRejected:
		return t.CVRejected
	case noticeCVApproved:
		return t.CVApproved
	case noticeDecisionApproved:
		return t.DecisionApproved
	case noticeDecisionRejected:
		return t.DecisionRejected
	case noticeAutoRejected:
		return t.AutoRejected
	case noticeIntakeClosed:
		return t.IntakeClosed
	case noticeInterviewed:
		return t.Interviewed
	case noticeInterviewReminder:
		return t.InterviewReminder
	case noticePostingClosed:
		return t.PostingClosed
	}
	return ""
}

// notify sends the notice of event to each of ids. It runs after the repository call has succeeded and
// never returns an error or panics: a failed lookup is logged and the decision stands.
func (s *Service) notify(ctx context.Context, event noticeEvent, ids ...uuid.UUID) {
	if len(ids) == 0 {
		return
	}
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("application notice panicked",
				logger.Op("application.notify"), logger.String("event", string(event)), logger.Any("panic", r))
		}
	}()
	if s.notices == nil || s.notices.templates.template(event) == "" {
		return
	}
	repository, ok := s.repository.(NoticeRepository)
	if !ok {
		return
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	contexts, err := repository.NoticeContexts(lookupCtx, ids)
	if err != nil {
		logger.FromContext(ctx).Warn("application notice lookup failed",
			logger.Op("application.notify"), logger.String("event", string(event)), logger.Cause(err))
		return
	}
	for _, nc := range contexts {
		msg, ok := s.notices.message(event, nc)
		if !ok {
			continue
		}
		s.notices.dispatcher.Dispatch("application:"+nc.ApplicationID.String()+":"+string(event), msg)
	}
}

// message builds the notice of event for one Application. It returns false when there is nothing to
// send. The variables carry the posting title, the Candidate's name, a link and (for a CV approval) the
// interview deadline. Reject reasons, CVs, transcripts, recordings, scores and storage links never go in.
func (n *notices) message(event noticeEvent, nc domain.NoticeContext) (email.Message, bool) {
	to := nc.CandidateEmail
	link := n.origin + "/applications/" + nc.ApplicationID.String()
	if event == noticeInterviewed && nc.Status != domain.StatusInterviewed {
		return email.Message{}, false
	}
	if event == noticeNewApplication || event == noticeInterviewed {
		to = nc.RecruiterEmail
		link = n.origin + "/recruiter/job-postings/" + nc.JobPostingID.String() + "/applications/" + nc.ApplicationID.String()
	}
	if to == "" {
		return email.Message{}, false
	}
	variables := map[string]string{
		"POSTING_TITLE":   html.EscapeString(nc.PostingTitle),
		"CANDIDATE_NAME":  html.EscapeString(nc.CandidateName),
		"APPLICATION_URL": html.EscapeString(link),
	}
	if event == noticeCVApproved || event == noticeInterviewReminder {
		if nc.InterviewDeadline == nil {
			return email.Message{}, false
		}
		variables["INTERVIEW_DEADLINE"] = html.EscapeString(nc.InterviewDeadline.UTC().Format(noticeDeadlineLayout))
	}
	return email.Message{
		ID:       uuid.NewString(),
		To:       to,
		Template: &email.HostedTemplate{ID: n.templates.template(event), Variables: variables},
	}, true
}

// NotifyInterviewed tells the Recruiter that a Candidate finished the recruitment interview. The interview
// service calls it once, after the session ended. It never fails the caller: a lookup problem is logged.
func (s *Service) NotifyInterviewed(ctx context.Context, applicationID uuid.UUID) {
	if s.cache != nil {
		ns := []string{cache.NSAdminOverview()}
		if scopes, ok := s.repository.(CacheScopeRepository); ok {
			lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
			resolved, err := scopes.ApplicationScopes(lookupCtx, []uuid.UUID{applicationID})
			cancel()
			if err == nil {
				for _, sc := range resolved {
					if sc.PostingID != uuid.Nil {
						ns = append(ns, cache.NSApplicationsPosting(sc.PostingID))
					}
					if sc.RecruiterID != uuid.Nil {
						ns = append(ns,
							cache.NSApplicationsOwner(sc.RecruiterID),
							cache.NSRecruiterOverview(sc.RecruiterID),
							cache.NSQBankPerf(sc.RecruiterID),
						)
					}
				}
			}
		}
		s.cache.Bump(ns...)
	}
	s.notify(ctx, noticeInterviewed, applicationID)
}

// PostingNoticeRepository is the optional read of the posting a close notice is about.
type PostingNoticeRepository interface {
	PostingNoticeContexts(ctx context.Context, ids []uuid.UUID) ([]domain.PostingNoticeContext, error)
}

// notifyClosed tells the Recruiter of each posting a call closed. It runs after the transaction committed and
// never returns an error or panics: a failed lookup is logged and the close stands.
func (s *Service) notifyClosed(ctx context.Context, closed []domain.ClosedPosting) {
	if len(closed) == 0 {
		return
	}
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("application notice panicked",
				logger.Op("application.notify_closed"), logger.Any("panic", r))
		}
	}()
	if s.notices == nil || s.notices.templates.template(noticePostingClosed) == "" {
		return
	}
	repository, ok := s.repository.(PostingNoticeRepository)
	if !ok {
		return
	}
	ids := make([]uuid.UUID, 0, len(closed))
	refunded := make(map[uuid.UUID]int32, len(closed))
	for _, c := range closed {
		ids = append(ids, c.PostingID)
		refunded[c.PostingID] = c.RefundedCoins
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	contexts, err := repository.PostingNoticeContexts(lookupCtx, ids)
	if err != nil {
		logger.FromContext(ctx).Warn("application notice lookup failed",
			logger.Op("application.notify_closed"), logger.String("event", string(noticePostingClosed)), logger.Cause(err))
		return
	}
	for _, pc := range contexts {
		if pc.RecruiterEmail == "" {
			continue
		}
		msg := email.Message{
			ID: uuid.NewString(),
			To: pc.RecruiterEmail,
			Template: &email.HostedTemplate{ID: s.notices.templates.template(noticePostingClosed), Variables: map[string]string{
				"POSTING_TITLE": html.EscapeString(pc.Title),
				"POSTING_URL":   html.EscapeString(s.notices.origin + "/recruiter/job-postings/" + pc.PostingID.String()),
				"REFUND_COINS":  strconv.Itoa(int(refunded[pc.PostingID])),
			}},
		}
		s.notices.dispatcher.Dispatch("posting:"+pc.PostingID.String()+":"+string(noticePostingClosed), msg)
	}
}

// ReminderRepository is the claim of the Applications to remind. The Repository implementation provides it.
type ReminderRepository interface {
	ClaimInterviewReminders(ctx context.Context, now time.Time, lead time.Duration) ([]uuid.UUID, error)
	// ReleaseInterviewReminders gives claimed Applications back for a retry.
	ReleaseInterviewReminders(ctx context.Context, ids []uuid.UUID) error
}

// TryDispatcher is the optional part of a MailDispatcher that says whether the queue took a message. The email
// Dispatcher provides it. A dispatcher without it is taken to accept everything.
type TryDispatcher interface {
	TryDispatch(label string, msg email.Message) bool
}

func (n *notices) tryDispatch(label string, msg email.Message) bool {
	if d, ok := n.dispatcher.(TryDispatcher); ok {
		return d.TryDispatch(label, msg)
	}
	n.dispatcher.Dispatch(label, msg)
	return true
}

// SendInterviewReminders reminds each Candidate whose interview deadline is within lead of now, once, and
// returns how many Applications it reminded. Claiming marks an Application as reminded for good, so the pass
// claims nothing when the reminder cannot be sent (no template, or the notices were never bound).
func (s *Service) SendInterviewReminders(ctx context.Context, now time.Time, lead time.Duration) (int, error) {
	if s.notices == nil || s.notices.templates.template(noticeInterviewReminder) == "" {
		return 0, nil
	}
	repository, ok := s.repository.(ReminderRepository)
	if !ok {
		return 0, apperror.New(apperror.CodeInternal, "interview reminders are not configured")
	}
	ids, err := repository.ClaimInterviewReminders(ctx, now, lead)
	if err != nil {
		return 0, err
	}
	return s.deliverReminders(ctx, repository, now, ids), nil
}

// deliverReminders mails the claimed Applications and returns how many mails the queue took. The claim already
// marked them as reminded, so what could not be mailed for a reason that may pass (the queue was full, the
// lookup failed) is given back and the next pass tries again. An Application that is no longer waiting for its
// interview, or whose deadline has passed, is dropped: reminding it would be wrong, and it stays marked. It
// never panics.
func (s *Service) deliverReminders(ctx context.Context, repository ReminderRepository, now time.Time, ids []uuid.UUID) (queued int) {
	if len(ids) == 0 {
		return 0
	}
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("application notice panicked",
				logger.Op("application.deliver_reminders"), logger.Any("panic", r))
		}
	}()
	release := func(ids []uuid.UUID) {
		releaseCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
		defer cancel()
		if err := repository.ReleaseInterviewReminders(releaseCtx, ids); err != nil {
			logger.FromContext(ctx).Warn("interview reminders could not be given back",
				logger.Op("application.deliver_reminders"), logger.Int("count", len(ids)), logger.Cause(err))
		}
	}
	lookups, ok := s.repository.(NoticeRepository)
	if !ok {
		release(ids)
		return 0
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	contexts, err := lookups.NoticeContexts(lookupCtx, ids)
	if err != nil {
		logger.FromContext(ctx).Warn("application notice lookup failed",
			logger.Op("application.deliver_reminders"), logger.String("event", string(noticeInterviewReminder)), logger.Cause(err))
		release(ids)
		return 0
	}
	var refused []uuid.UUID
	for _, nc := range contexts {
		if nc.Status != domain.StatusInterviewEligible || nc.InterviewDeadline == nil || !nc.InterviewDeadline.After(now) {
			continue
		}
		msg, ok := s.notices.message(noticeInterviewReminder, nc)
		if !ok {
			continue
		}
		if s.notices.tryDispatch("application:"+nc.ApplicationID.String()+":"+string(noticeInterviewReminder), msg) {
			queued++
		} else {
			refused = append(refused, nc.ApplicationID)
		}
	}
	if len(refused) > 0 {
		release(refused)
	}
	return queued
}
