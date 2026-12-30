package service

import (
	"context"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

// noticeLookupTimeout bounds the one read a deposit email needs, so a slow database never holds a webhook.
const noticeLookupTimeout = 5 * time.Second

// MailDispatcher enqueues without waiting for the provider. The email Dispatcher satisfies it.
type MailDispatcher interface{ Dispatch(string, email.Message) }

// NoticeTemplates names the provider-hosted template of each deposit outcome. An empty ID skips that notice.
type NoticeTemplates struct {
	Succeeded, Failed, Cancelled string
}

// ContactRepository is the optional read of a top-up owner. The Repository implementation provides it; the
// service asserts it at call time.
type ContactRepository interface {
	UserContact(ctx context.Context, userID uuid.UUID) (domain.Contact, error)
}

type notices struct {
	dispatcher MailDispatcher
	origin     string
	templates  NoticeTemplates
}

// SetNotices binds the dispatcher and the hosted templates at startup. No email copy is rendered here.
func (s *Service) SetNotices(dispatcher MailDispatcher, origin string, t NoticeTemplates) error {
	if dispatcher == nil {
		return fmt.Errorf("wallet notice dispatcher is required")
	}
	for name, id := range map[string]string{"deposit_succeeded": t.Succeeded, "deposit_failed": t.Failed, "deposit_cancelled": t.Cancelled} {
		if strings.TrimSpace(id) == "" {
			logger.FromContext(context.Background()).Warn("wallet notice disabled: no template configured", logger.Op("wallet.notices"), logger.String("event", name))
		}
	}
	s.notices = &notices{dispatcher: dispatcher, origin: strings.TrimRight(origin, "/"), templates: t}
	return nil
}

func (t NoticeTemplates) forStatus(status domain.TransactionStatus) string {
	switch status {
	case domain.StatusSuccess:
		return t.Succeeded
	case domain.StatusFailed:
		return t.Failed
	case domain.StatusCancelled:
		return t.Cancelled
	}
	return ""
}

// notifyDeposit emails the owner of a top-up whose status just changed. The caller runs it after the transaction
// committed and only for the call that settled the top-up, so a replayed webhook or a repeated sync sends
// nothing. It never returns an error or panics: a failed lookup is logged and the settlement stands.
func (s *Service) notifyDeposit(ctx context.Context, tx domain.Transaction, payment *payos.PaymentLink) {
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("wallet notice panicked", logger.Op("wallet.notify_deposit"), logger.Any("panic", r))
		}
	}()
	if s.notices == nil || tx.To == nil || payment == nil {
		return
	}
	templateID := s.notices.templates.forStatus(tx.Status)
	if templateID == "" {
		return
	}
	contacts, ok := s.repo.(ContactRepository)
	if !ok {
		return
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	contact, err := contacts.UserContact(lookupCtx, *tx.To)
	if err != nil {
		logger.FromContext(ctx).Warn("wallet notice lookup failed",
			logger.Op("wallet.notify_deposit"), logger.String("status", string(tx.Status)), logger.Cause(err))
		return
	}
	if contact.Email == "" {
		return
	}
	name := strings.TrimSpace(contact.Name)
	if name == "" {
		name = "there"
	}
	page := "/billing"
	if contact.Role == "recruiter" {
		page = "/recruiter/billing"
	}
	s.notices.dispatcher.Dispatch("wallet:"+tx.ID.String()+":"+string(tx.Status), email.Message{
		ID: uuid.NewString(),
		To: contact.Email,
		Template: &email.HostedTemplate{ID: templateID, Variables: map[string]string{
			"USER_NAME":   html.EscapeString(name),
			"COIN_AMOUNT": strconv.Itoa(int(tx.Amount)),
			"AMOUNT_VND":  groupThousands(payment.Amount),
			"ORDER_CODE":  strconv.FormatInt(payment.OrderCode, 10),
			"WALLET_URL":  html.EscapeString(s.notices.origin + page),
		}},
	})
}

// groupThousands writes 50000 as 50,000.
func groupThousands(n int) string {
	digits := strconv.Itoa(n)
	sign := ""
	if strings.HasPrefix(digits, "-") {
		sign, digits = "-", digits[1:]
	}
	var b strings.Builder
	for i, d := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(d)
	}
	return sign + b.String()
}
