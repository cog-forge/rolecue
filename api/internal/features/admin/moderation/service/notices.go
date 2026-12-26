package service

import (
	"fmt"
	"html"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/admin/moderation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/google/uuid"
)

// MailDispatcher enqueues without waiting for the provider.
type MailDispatcher interface{ Dispatch(string, email.Message) }

type Notices struct {
	dispatcher             MailDispatcher
	origin                 string
	approvedID, rejectedID string
}

// SetNotices binds provider-hosted templates at startup. No email copy or layout is rendered here.
func (s *Service) SetNotices(dispatcher MailDispatcher, origin, approvedID, rejectedID string) error {
	if dispatcher == nil || strings.TrimSpace(approvedID) == "" || strings.TrimSpace(rejectedID) == "" {
		return fmt.Errorf("moderation email dispatcher and both template IDs are required")
	}
	s.notices = &Notices{dispatcher: dispatcher, origin: strings.TrimRight(origin, "/"), approvedID: approvedID, rejectedID: rejectedID}
	return nil
}

const (
	// maxVariableChars is Resend's limit for one string variable of a hosted template.
	maxVariableChars = 2000
	// maxEscapedChars is the longest html.EscapeString makes one character: "'" becomes "&#39;".
	maxEscapedChars = 5
	// rejectReasonChunk characters always fit in one variable, however many of them are escaped.
	rejectReasonChunk = maxVariableChars / maxEscapedChars
)

// rejectReasonKeys are the variables the hosted rejection template prints one after the other. Together they hold
// 1,600 characters; the longest text is a 1,000-character reason behind the IDs of all 15 rules (106 characters).
var rejectReasonKeys = [...]string{"REJECT_REASON_1", "REJECT_REASON_2", "REJECT_REASON_3", "REJECT_REASON_4"}

// rejectText is the reason with the cited rules in front, "[JP-08, JP-10] reason": the template has no variable
// of its own for them.
func rejectText(decision domain.Decision) string {
	reason := ""
	if decision.Reason != nil {
		reason = *decision.Reason
	}
	return "[" + strings.Join(decision.RuleIDs, ", ") + "] " + reason
}

func (n *Notices) send(posting domain.ReviewPosting, decision domain.Decision) {
	variables := map[string]string{
		"POSTING_TITLE": html.EscapeString(posting.Title),
		"POSTING_URL":   n.origin + "/recruiter/job-postings/" + posting.ID.String(),
	}
	templateID := n.approvedID
	if decision.Status == domain.PostingStatusRejected {
		templateID = n.rejectedID
		// Split before escaping, so no escape sequence is cut in two.
		runes := []rune(rejectText(decision))
		for i, key := range rejectReasonKeys {
			start, end := min(i*rejectReasonChunk, len(runes)), min((i+1)*rejectReasonChunk, len(runes))
			variables[key] = html.EscapeString(string(runes[start:end]))
		}
	}
	// Only a successful SQL transition gets here. A resubmission creates a new message, while
	// dispatcher retries reuse the same ID and template variables.
	msg := email.Message{
		ID:       uuid.NewString(),
		To:       posting.Recruiter.Email,
		Template: &email.HostedTemplate{ID: templateID, Variables: variables},
	}
	n.dispatcher.Dispatch("moderation:"+posting.ID.String()+":"+string(decision.Status), msg)
}
