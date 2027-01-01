package service_test

import (
	"context"
	"errors"
	"html"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/domain"
	"github.com/cog-forge/rolecue/api/internal/features/marketplace/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/google/uuid"
)

type mailRecorder struct {
	labels   []string
	messages []email.Message
}

func (r *mailRecorder) Dispatch(label string, m email.Message) {
	r.labels = append(r.labels, label)
	r.messages = append(r.messages, m)
}

// noticeRepo fakes the writes a notice follows. Every guarded write answers with its configured result.
type noticeRepo struct {
	service.Repository
	listing  domain.Listing
	written  bool // what Approve, Reject, Suspend and Delist report
	checkout domain.PurchaseResult
	emails   map[uuid.UUID]string
	emailErr error
	// gets counts the listing reads; lastGetBounded says whether the last one had a deadline.
	gets           int
	lastGetBounded bool
}

func (r *noticeRepo) EnsureUser(context.Context, uuid.UUID) error { return nil }
func (r *noticeRepo) Get(ctx context.Context, _ uuid.UUID) (domain.Listing, bool, error) {
	r.gets++
	_, bounded := ctx.Deadline()
	r.lastGetBounded = bounded
	return r.listing, true, nil
}
func (r *noticeRepo) Approve(context.Context, uuid.UUID, uuid.UUID, time.Time) (bool, error) {
	return r.written, nil
}
func (r *noticeRepo) Reject(context.Context, uuid.UUID, uuid.UUID, time.Time, string) (bool, error) {
	return r.written, nil
}
func (r *noticeRepo) Suspend(context.Context, uuid.UUID, uuid.UUID, string) (bool, error) {
	return r.written, nil
}
func (r *noticeRepo) Delist(context.Context, uuid.UUID, uuid.UUID, time.Time) (bool, error) {
	return r.written, nil
}
func (r *noticeRepo) Checkout(context.Context, domain.PurchaseRequest) (domain.PurchaseResult, error) {
	return r.checkout, nil
}
func (r *noticeRepo) UserEmail(_ context.Context, id uuid.UUID) (string, error) {
	if r.emailErr != nil {
		return "", r.emailErr
	}
	return r.emails[id], nil
}

var (
	noticeSeller  = uuid.MustParse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
	noticeBuyer   = uuid.MustParse("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
	noticeAdmin   = uuid.MustParse("cccccccc-cccc-4ccc-8ccc-cccccccccccc")
	noticeListing = uuid.MustParse("dddddddd-dddd-4ddd-8ddd-dddddddddddd")
)

func newNoticeRepo(status domain.Status, written bool) *noticeRepo {
	return &noticeRepo{
		listing: domain.Listing{
			ID: noticeListing, SellerID: noticeSeller, SellerName: "Seller",
			Payload: domain.Payload{Title: "Mina <Rig>", PriceCoins: 20}, Status: status,
		},
		written:  written,
		checkout: domain.PurchaseResult{Receipt: domain.Receipt{TransactionID: uuid.New(), Amount: 20}},
		emails:   map[uuid.UUID]string{noticeSeller: "seller@example.test", noticeBuyer: "buyer@example.test"},
	}
}

func newNoticeService(t *testing.T, repo *noticeRepo, rec *mailRecorder) *service.Service {
	t.Helper()
	svc := service.New(repo, nil)
	if err := svc.SetNotices(rec, "https://rolecue.test/", service.NoticeTemplates{
		Approved: "tpl-approved", Rejected: "tpl-rejected", Suspended: "tpl-suspended", Delisted: "tpl-delisted",
		PurchaseReceipt: "tpl-receipt", PurchaseSold: "tpl-sold",
	}); err != nil {
		t.Fatal(err)
	}
	return svc
}

func listingURL() string {
	return "https://rolecue.test/marketplace/my-listings/" + noticeListing.String()
}

func TestListingTransitionsEmailTheSeller(t *testing.T) {
	ctx := context.Background()
	now := time.Now()
	rows := []struct {
		name     string
		status   domain.Status
		run      func(s *service.Service) error
		template string
		reason   string
	}{
		{"approved", domain.StatusActive, func(s *service.Service) error {
			_, err := s.Approve(ctx, noticeAdmin, "admin", noticeListing, now)
			return err
		}, "tpl-approved", ""},
		{"rejected", domain.StatusRejected, func(s *service.Service) error {
			_, err := s.Reject(ctx, noticeAdmin, "admin", noticeListing, now, "Preview is blurry")
			return err
		}, "tpl-rejected", "Preview is blurry"},
		{"suspended", domain.StatusSuspended, func(s *service.Service) error {
			_, err := s.Suspend(ctx, noticeAdmin, "admin", noticeListing, "Rights dispute")
			return err
		}, "tpl-suspended", "Rights dispute"},
		{"delisted", domain.StatusDelisted, func(s *service.Service) error {
			_, err := s.Delist(ctx, noticeSeller, noticeListing, now)
			return err
		}, "tpl-delisted", ""},
	}
	for _, tc := range rows {
		t.Run(tc.name, func(t *testing.T) {
			rec := &mailRecorder{}
			s := newNoticeService(t, newNoticeRepo(tc.status, true), rec)

			if err := tc.run(s); err != nil {
				t.Fatal(err)
			}

			if len(rec.messages) != 1 {
				t.Fatalf("dispatched %d mails %v, want 1", len(rec.messages), rec.labels)
			}
			m := rec.messages[0]
			if m.To != "seller@example.test" || m.Template == nil || m.Template.ID != tc.template || m.ID == "" || m.Subject != "" {
				t.Fatalf("message = %+v", m)
			}
			vars := m.Template.Variables
			if vars["LISTING_TITLE"] != "Mina &lt;Rig&gt;" || vars["LISTING_URL"] != listingURL() {
				t.Fatalf("variables = %v", vars)
			}
			if got := strings.Join(reasonParts(vars, tc.name), ""); got != tc.reason {
				t.Fatalf("reason variables carry %q, want %q", got, tc.reason)
			}
			if !strings.HasPrefix(rec.labels[0], "marketplace:"+noticeListing.String()+":") {
				t.Fatalf("label = %q", rec.labels[0])
			}
		})
	}
}

// reasonParts concatenates REJECT_REASON_1..8 (rejected) or REASON_1..8 (suspended).
func reasonParts(vars map[string]string, event string) []string {
	prefix := ""
	switch event {
	case "rejected":
		prefix = "REJECT_REASON_"
	case "suspended":
		prefix = "REASON_"
	default:
		return nil
	}
	parts := make([]string, 0, 8)
	for i := 1; i <= 8; i++ {
		parts = append(parts, vars[prefix+strconv.Itoa(i)])
	}
	return parts
}

// A repeated suspend or delist answers with the current state and writes nothing: no second mail.
func TestRepeatedSuspendAndDelistSendNothing(t *testing.T) {
	ctx := context.Background()
	rec := &mailRecorder{}
	s := newNoticeService(t, newNoticeRepo(domain.StatusSuspended, false), rec)
	if _, err := s.Suspend(ctx, noticeAdmin, "admin", noticeListing, "Rights dispute"); err != nil {
		t.Fatal(err)
	}
	s = newNoticeService(t, newNoticeRepo(domain.StatusDelisted, false), rec)
	if _, err := s.Delist(ctx, noticeSeller, noticeListing, time.Now()); err != nil {
		t.Fatal(err)
	}
	if len(rec.messages) != 0 {
		t.Fatalf("a repeat dispatched %v", rec.labels)
	}
}

func TestNoMailWhenTheDecisionDidNotHappen(t *testing.T) {
	rec := &mailRecorder{}
	s := newNoticeService(t, newNoticeRepo(domain.StatusActive, false), rec) // not pending: the approve is refused
	if _, err := s.Approve(context.Background(), noticeAdmin, "admin", noticeListing, time.Now()); err == nil {
		t.Fatal("Approve() error = nil, want a refusal")
	}
	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v for a refused approve", rec.labels)
	}
}

func TestReasonChunksAreEscapedWithinTheLimitAndReassemble(t *testing.T) {
	reason := "a&<\"" + strings.Repeat(`<&"'`, 499) // the longest reason: 2000 characters, every one escaped
	rec := &mailRecorder{}
	s := newNoticeService(t, newNoticeRepo(domain.StatusRejected, true), rec)
	if _, err := s.Reject(context.Background(), noticeAdmin, "admin", noticeListing, time.Now(), reason); err != nil {
		t.Fatal(err)
	}
	vars := rec.messages[0].Template.Variables
	var joined strings.Builder
	for i := 1; i <= 8; i++ {
		part := vars["REJECT_REASON_"+strconv.Itoa(i)]
		if len(part) > 2000 {
			t.Fatalf("REJECT_REASON_%d has %d characters, Resend allows 2000", i, len(part))
		}
		joined.WriteString(part)
	}
	if joined.String() != html.EscapeString(reason) {
		t.Fatal("the chunks do not reassemble into the escaped reason")
	}
}

func TestPurchaseEmailsTheBuyerAReceiptAndTheSellerTheSale(t *testing.T) {
	rec := &mailRecorder{}
	s := newNoticeService(t, newNoticeRepo(domain.StatusActive, true), rec)
	key, err := ledger.NewMarketplaceKey(noticeListing, 20, "q7Zt3KfA9xLmP2Vd")
	if err != nil {
		t.Fatal(err)
	}

	if _, err := s.Purchase(context.Background(), noticeBuyer, noticeListing, 20, key); err != nil {
		t.Fatal(err)
	}

	if len(rec.messages) != 2 {
		t.Fatalf("dispatched %d mails %v, want a receipt and a sale", len(rec.messages), rec.labels)
	}
	receipt, sale := rec.messages[0], rec.messages[1]
	if receipt.To != "buyer@example.test" || receipt.Template.ID != "tpl-receipt" ||
		receipt.Template.Variables["INVENTORY_URL"] != "https://rolecue.test/avatar-studio" ||
		receipt.Template.Variables["PRICE_COINS"] != "20" || receipt.Template.Variables["LISTING_TITLE"] != "Mina &lt;Rig&gt;" {
		t.Fatalf("receipt = %+v", receipt)
	}
	if sale.To != "seller@example.test" || sale.Template.ID != "tpl-sold" ||
		sale.Template.Variables["PRICE_COINS"] != "20" || sale.Template.Variables["LISTING_URL"] != listingURL() {
		t.Fatalf("sale = %+v", sale)
	}
	for key, value := range sale.Template.Variables {
		if strings.Contains(value, "buyer@example.test") || strings.Contains(value, noticeBuyer.String()) {
			t.Fatalf("the sale mail leaks the buyer through %s=%q", key, value)
		}
	}
}

func TestReplayedPurchaseSendsNothing(t *testing.T) {
	repo := newNoticeRepo(domain.StatusActive, true)
	repo.checkout.Replayed = true
	rec := &mailRecorder{}
	s := newNoticeService(t, repo, rec)
	key, _ := ledger.NewMarketplaceKey(noticeListing, 20, "q7Zt3KfA9xLmP2Vd")

	if _, err := s.Purchase(context.Background(), noticeBuyer, noticeListing, 20, key); err != nil {
		t.Fatal(err)
	}
	if len(rec.messages) != 0 {
		t.Fatalf("a replay dispatched %v", rec.labels)
	}
}

func TestAddressLookupFailureNeverFailsTheAction(t *testing.T) {
	repo := newNoticeRepo(domain.StatusActive, true)
	repo.emailErr = errors.New("database unavailable")
	rec := &mailRecorder{}
	s := newNoticeService(t, repo, rec)
	if _, err := s.Approve(context.Background(), noticeAdmin, "admin", noticeListing, time.Now()); err != nil {
		t.Fatalf("the approval stands when the lookup fails: %v", err)
	}
	if len(rec.messages) != 0 {
		t.Fatalf("dispatched %v after a failed lookup", rec.labels)
	}
}

func TestSetNoticesRequiresADispatcher(t *testing.T) {
	if err := service.New(newNoticeRepo(domain.StatusActive, true), nil).SetNotices(nil, "https://rolecue.test", service.NoticeTemplates{}); err == nil {
		t.Fatal("SetNotices(nil) error = nil, want an error")
	}
}

// The purchase has already taken the coins: the lookup behind the mail must not hold the request without a
// bound, and must not run at all when no purchase mail is configured.
func TestPurchaseLookupIsBoundedAndSkippedWhenBothMailsAreOff(t *testing.T) {
	key, _ := ledger.NewMarketplaceKey(noticeListing, 20, "q7Zt3KfA9xLmP2Vd")

	repo := newNoticeRepo(domain.StatusActive, true)
	rec := &mailRecorder{}
	s := newNoticeService(t, repo, rec)
	if _, err := s.Purchase(context.Background(), noticeBuyer, noticeListing, 20, key); err != nil {
		t.Fatal(err)
	}
	if repo.gets != 1 || !repo.lastGetBounded {
		t.Fatalf("listing reads = %d, bounded = %v; want one read with a deadline", repo.gets, repo.lastGetBounded)
	}

	off := newNoticeRepo(domain.StatusActive, true)
	svc := service.New(off, nil)
	if err := svc.SetNotices(&mailRecorder{}, "https://rolecue.test", service.NoticeTemplates{Approved: "tpl-approved"}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Purchase(context.Background(), noticeBuyer, noticeListing, 20, key); err != nil {
		t.Fatal(err)
	}
	if off.gets != 0 {
		t.Fatalf("listing reads = %d with both purchase templates blank, want none", off.gets)
	}
}
