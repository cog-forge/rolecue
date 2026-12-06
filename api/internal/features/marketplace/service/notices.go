package service

import (
	"context"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/google/uuid"
)

// noticeLookupTimeout bounds the reads a notice needs, so a slow database never holds a decision open.
const noticeLookupTimeout = 5 * time.Second

// reasonChunks and reasonChunkRunes split a reason (at most domain.MaxText characters) over eight variables:
// Resend allows 2,000 characters per variable and HTML escaping can lengthen a character up to six times.
const (
	reasonChunks     = 8
	reasonChunkRunes = 250
)

// MailDispatcher enqueues without waiting for the provider. The email Dispatcher satisfies it.
type MailDispatcher interface{ Dispatch(string, email.Message) }

// NoticeTemplates names the provider-hosted template of each marketplace notice. An empty ID skips that notice.
type NoticeTemplates struct {
	Approved, Rejected, Suspended, Delisted, PurchaseReceipt, PurchaseSold string
}

// EmailRepository is the optional read of an account's address. The Repository implementation provides it; the
// service asserts it at call time.
type EmailRepository interface {
	UserEmail(ctx context.Context, id uuid.UUID) (string, error)
}

type notices struct {
	dispatcher MailDispatcher
	origin     string
	templates  NoticeTemplates
}

type noticeEvent string

const (
	noticeApproved        noticeEvent = "approved"
	noticeRejected        noticeEvent = "rejected"
	noticeSuspended       noticeEvent = "suspended"
	noticeDelisted        noticeEvent = "delisted"
	noticePurchaseReceipt noticeEvent = "purchase_receipt"
	noticePurchaseSold    noticeEvent = "purchase_sold"
)

// SetNotices binds the dispatcher and the hosted templates at startup. No email copy is rendered here.
func (s *Service) SetNotices(dispatcher MailDispatcher, origin string, t NoticeTemplates) error {
	if dispatcher == nil {
		return fmt.Errorf("marketplace notice dispatcher is required")
	}
	for name, id := range map[noticeEvent]string{noticeApproved: t.Approved, noticeRejected: t.Rejected, noticeSuspended: t.Suspended,
		noticeDelisted: t.Delisted, noticePurchaseReceipt: t.PurchaseReceipt, noticePurchaseSold: t.PurchaseSold} {
		if strings.TrimSpace(id) == "" {
			logger.FromContext(context.Background()).Warn("marketplace notice disabled: no template configured", logger.Op("marketplace.notices"), logger.String("event", string(name)))
		}
	}
	s.notices = &notices{dispatcher: dispatcher, origin: strings.TrimRight(origin, "/"), templates: t}
	return nil
}

func (t NoticeTemplates) template(event noticeEvent) string {
	switch event {
	case noticeApproved:
		return t.Approved
	case noticeRejected:
		return t.Rejected
	case noticeSuspended:
		return t.Suspended
	case noticeDelisted:
		return t.Delisted
	case noticePurchaseReceipt:
		return t.PurchaseReceipt
	case noticePurchaseSold:
		return t.PurchaseSold
	}
	return ""
}

// send looks the address up and enqueues one notice. It never returns an error or panics: a failed lookup is
// logged and the action it follows stands.
func (s *Service) send(ctx context.Context, event noticeEvent, label string, account uuid.UUID, variables map[string]string) {
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("marketplace notice panicked",
				logger.Op("marketplace.notify"), logger.String("event", string(event)), logger.Any("panic", r))
		}
	}()
	if s.notices == nil {
		return
	}
	templateID := s.notices.templates.template(event)
	if templateID == "" {
		return
	}
	emails, ok := s.repo.(EmailRepository)
	if !ok {
		return
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	address, err := emails.UserEmail(lookupCtx, account)
	if err != nil {
		logger.FromContext(ctx).Warn("marketplace notice lookup failed",
			logger.Op("marketplace.notify"), logger.String("event", string(event)), logger.Cause(err))
		return
	}
	if address == "" {
		return
	}
	s.notices.dispatcher.Dispatch(label, email.Message{
		ID:       uuid.NewString(),
		To:       address,
		Template: &email.HostedTemplate{ID: templateID, Variables: variables},
	})
}

func (s *Service) listingURL(id uuid.UUID) string {
	return html.EscapeString(s.notices.origin + "/marketplace/my-listings/" + id.String())
}

// notifyListing tells the seller of l about a decision or a delist. reason is the Admin's text for a reject or
// a suspend and empty otherwise. Call it only for the call that changed the listing.
func (s *Service) notifyListing(ctx context.Context, event noticeEvent, l domain.Listing, reason string) {
	if s.notices == nil {
		return
	}
	variables := map[string]string{
		"LISTING_TITLE": html.EscapeString(l.Title),
		"LISTING_URL":   s.listingURL(l.ID),
	}
	switch event {
	case noticeRejected:
		addReason(variables, "REJECT_REASON_", reason)
	case noticeSuspended:
		addReason(variables, "REASON_", reason)
	}
	s.send(ctx, event, "marketplace:"+l.ID.String()+":"+string(event), l.SellerID, variables)
}

// addReason writes the escaped reason over prefix1..prefix8, 250 characters each, so every variable stays far
// below the 2,000-character limit and the chunks concatenate back into the reason.
func addReason(variables map[string]string, prefix, reason string) {
	runes := []rune(reason)
	for i := 0; i < reasonChunks; i++ {
		start, end := min(i*reasonChunkRunes, len(runes)), min((i+1)*reasonChunkRunes, len(runes))
		variables[prefix+strconv.Itoa(i+1)] = html.EscapeString(string(runes[start:end]))
	}
}

// notifyPurchase sends the buyer a receipt and the seller the sale. The seller's mail names the listing and the
// price only, never the buyer. Call it only for a purchase that was just made, not for a replay.
func (s *Service) notifyPurchase(ctx context.Context, buyer, listingID uuid.UUID, price int32) {
	if s.notices == nil {
		return
	}
	defer func() {
		if r := recover(); r != nil {
			logger.FromContext(ctx).Warn("marketplace notice panicked", logger.Op("marketplace.notify_purchase"), logger.Any("panic", r))
		}
	}()
	// The coins are already taken: look nothing up when no purchase mail is configured, and bound the one read
	// the mails need so the purchase response never waits on a slow database.
	if s.notices.templates.PurchaseReceipt == "" && s.notices.templates.PurchaseSold == "" {
		return
	}
	lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), noticeLookupTimeout)
	defer cancel()
	listing, ok, err := s.repo.Get(lookupCtx, listingID)
	if err != nil || !ok {
		logger.FromContext(ctx).Warn("marketplace notice lookup failed", logger.Op("marketplace.notify_purchase"), logger.Cause(err))
		return
	}
	amount := strconv.Itoa(int(price))
	title := html.EscapeString(listing.Title)
	s.send(ctx, noticePurchaseReceipt, "marketplace:"+listingID.String()+":"+string(noticePurchaseReceipt), buyer, map[string]string{
		"LISTING_TITLE": title,
		"PRICE_COINS":   amount,
		"INVENTORY_URL": html.EscapeString(s.notices.origin + "/avatar-studio"),
	})
	s.send(ctx, noticePurchaseSold, "marketplace:"+listingID.String()+":"+string(noticePurchaseSold), listing.SellerID, map[string]string{
		"LISTING_TITLE": title,
		"PRICE_COINS":   amount,
		"LISTING_URL":   s.listingURL(listingID),
	})
}
