package tests

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
)

type mailRecorder struct {
	labels   []string
	messages []email.Message
}

func (r *mailRecorder) Dispatch(label string, m email.Message) {
	r.labels = append(r.labels, label)
	r.messages = append(r.messages, m)
}

// contactRepo adds the owner lookup the deposit notices read.
type contactRepo struct {
	*MockRepo
	contact domain.Contact
	err     error
}

func (r *contactRepo) UserContact(_ context.Context, _ uuid.UUID) (domain.Contact, error) {
	return r.contact, r.err
}

func noticeTemplates() service.NoticeTemplates {
	return service.NoticeTemplates{Succeeded: "tpl-succeeded", Failed: "tpl-failed", Cancelled: "tpl-cancelled"}
}

const noticeOrder = int64(123456789012)

// webhookCase wires one PayOS webhook for a pending top-up of 100 coins (50,000 VND) that PayOS reports as status.
func webhookCase(t *testing.T, status payos.PaymentLinkStatus, settledAs domain.TransactionStatus, current domain.TransactionStatus, contact contactRepo) (*service.Service, *mailRecorder, []byte) {
	t.Helper()
	userID, txID := uuid.New(), uuid.New()
	body := []byte(`{"code":"00","success":true,"data":{"orderCode":123456789012}}`)
	payload := &payos.WebhookData{Code: "00", Success: true}
	payload.Data.OrderCode = noticeOrder

	payosMock := new(MockPayOS)
	payosMock.On("VerifyWebhookData", body).Return(payload, nil)
	payosMock.On("GetPaymentLink", mock.Anything, noticeOrder).Return(&payos.PaymentLink{
		OrderCode: noticeOrder, Amount: 50000, AmountPaid: 50000, Status: status,
	}, nil)

	repo := contact
	repo.MockRepo = new(MockRepo)
	locked := domain.Transaction{ID: txID, To: &userID, Amount: 100, Status: current, PayOSOrderCode: ptr(noticeOrder)}
	settled := locked
	settled.Status = settledAs
	repo.On("GetTransactionByPayOSOrderCodeForUpdate", mock.Anything, (*repository.Queries)(nil), noticeOrder).Return(locked, nil)
	repo.On("UpdateTransactionStatus", mock.Anything, (*repository.Queries)(nil), txID, settledAs).Return(settled, nil).Maybe()
	repo.On("CreditPaidOrder", mock.Anything, (*repository.Queries)(nil), userID, int32(100)).Return(nil).Maybe()

	svc := service.NewService(&repo, payosMock)
	rec := &mailRecorder{}
	if err := svc.SetNotices(rec, "https://rolecue.test/", noticeTemplates()); err != nil {
		t.Fatal(err)
	}
	return svc, rec, body
}

func ptr[T any](v T) *T { return &v }

func TestDepositNoticePerOutcome(t *testing.T) {
	cases := []struct {
		name     string
		payos    payos.PaymentLinkStatus
		settled  domain.TransactionStatus
		template string
	}{
		{"paid", payos.PaymentLinkStatusPaid, domain.StatusSuccess, "tpl-succeeded"},
		{"cancelled", payos.PaymentLinkStatusCancelled, domain.StatusCancelled, "tpl-cancelled"},
		{"expired", payos.PaymentLinkStatusExpired, domain.StatusFailed, "tpl-failed"},
		{"failed", payos.PaymentLinkStatusFailed, domain.StatusFailed, "tpl-failed"},
		{"underpaid", payos.PaymentLinkStatusUnderpaid, domain.StatusFailed, "tpl-failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			contact := contactRepo{contact: domain.Contact{Name: "Ada <Lovelace>", Email: "ada@example.test", Role: "candidate"}}
			svc, rec, body := webhookCase(t, tc.payos, tc.settled, domain.StatusPending, contact)

			assert.NoError(t, svc.HandlePayOSWebhook(context.Background(), body))

			if assert.Len(t, rec.messages, 1) {
				m := rec.messages[0]
				assert.Equal(t, "ada@example.test", m.To)
				assert.NotEmpty(t, m.ID)
				assert.Empty(t, m.Subject)
				if assert.NotNil(t, m.Template) {
					assert.Equal(t, tc.template, m.Template.ID)
					assert.Equal(t, map[string]string{
						"USER_NAME": "Ada &lt;Lovelace&gt;", "COIN_AMOUNT": "100", "AMOUNT_VND": "50,000",
						"ORDER_CODE": "123456789012", "WALLET_URL": "https://rolecue.test/billing",
					}, m.Template.Variables)
				}
				assert.Contains(t, rec.labels[0], "wallet:")
				assert.Contains(t, rec.labels[0], ":"+string(tc.settled))
			}
		})
	}
}

func TestRecruiterDepositNoticeLinksToTheRecruiterBilling(t *testing.T) {
	contact := contactRepo{contact: domain.Contact{Name: "Rec", Email: "rec@example.test", Role: "recruiter"}}
	svc, rec, body := webhookCase(t, payos.PaymentLinkStatusPaid, domain.StatusSuccess, domain.StatusPending, contact)

	assert.NoError(t, svc.HandlePayOSWebhook(context.Background(), body))

	if assert.Len(t, rec.messages, 1) {
		assert.Equal(t, "https://rolecue.test/recruiter/billing", rec.messages[0].Template.Variables["WALLET_URL"])
	}
}

// A webhook PayOS sends again, or a sync after the webhook, finds the top-up already settled.
func TestADepositAlreadySettledSendsNothing(t *testing.T) {
	contact := contactRepo{contact: domain.Contact{Name: "Ada", Email: "ada@example.test", Role: "candidate"}}
	svc, rec, body := webhookCase(t, payos.PaymentLinkStatusPaid, domain.StatusSuccess, domain.StatusSuccess, contact)

	assert.NoError(t, svc.HandlePayOSWebhook(context.Background(), body))
	assert.Empty(t, rec.messages, "a replay must not send a second receipt")
}

func TestSyncSendsTheReceiptOnceAndNothingForASettledTopUp(t *testing.T) {
	userID, txID := uuid.New(), uuid.New()
	pending := domain.Transaction{ID: txID, To: &userID, Amount: 100, Status: domain.StatusPending, PayOSOrderCode: ptr(noticeOrder)}
	settled := pending
	settled.Status = domain.StatusSuccess

	payosMock := new(MockPayOS)
	payosMock.On("GetPaymentLink", mock.Anything, noticeOrder).Return(&payos.PaymentLink{OrderCode: noticeOrder, Amount: 50000, AmountPaid: 50000, Status: payos.PaymentLinkStatusPaid}, nil)
	repo := &contactRepo{MockRepo: new(MockRepo), contact: domain.Contact{Name: "Ada", Email: "ada@example.test", Role: "candidate"}}
	repo.On("GetTransactionByPayOSOrderCode", mock.Anything, noticeOrder).Return(pending, nil).Once()
	repo.On("GetTransactionByPayOSOrderCodeForUpdate", mock.Anything, (*repository.Queries)(nil), noticeOrder).Return(pending, nil).Once()
	repo.On("UpdateTransactionStatus", mock.Anything, (*repository.Queries)(nil), txID, domain.StatusSuccess).Return(settled, nil)
	repo.On("CreditPaidOrder", mock.Anything, (*repository.Queries)(nil), userID, int32(100)).Return(nil)
	repo.On("GetTransactionByPayOSOrderCode", mock.Anything, noticeOrder).Return(settled, nil)

	svc := service.NewService(repo, payosMock)
	rec := &mailRecorder{}
	if err := svc.SetNotices(rec, "https://rolecue.test", noticeTemplates()); err != nil {
		t.Fatal(err)
	}

	got, err := svc.SyncDepositStatus(context.Background(), userID, noticeOrder)
	assert.NoError(t, err)
	assert.Equal(t, domain.StatusSuccess, got.Status)
	assert.Len(t, rec.messages, 1)

	_, err = svc.SyncDepositStatus(context.Background(), userID, noticeOrder) // the page polls again
	assert.NoError(t, err)
	assert.Len(t, rec.messages, 1, "the second sync finds the top-up settled")
}

func TestContactLookupFailureKeepsTheSettlement(t *testing.T) {
	contact := contactRepo{err: errors.New("database unavailable")}
	svc, rec, body := webhookCase(t, payos.PaymentLinkStatusPaid, domain.StatusSuccess, domain.StatusPending, contact)

	assert.NoError(t, svc.HandlePayOSWebhook(context.Background(), body))
	assert.Empty(t, rec.messages)
}

func TestDepositNoticeStaysOffWithoutItsTemplate(t *testing.T) {
	contact := contactRepo{contact: domain.Contact{Name: "Ada", Email: "ada@example.test", Role: "candidate"}}
	svc, _, body := webhookCase(t, payos.PaymentLinkStatusCancelled, domain.StatusCancelled, domain.StatusPending, contact)
	rec := &mailRecorder{}
	templates := noticeTemplates()
	templates.Cancelled = ""
	if err := svc.SetNotices(rec, "https://rolecue.test", templates); err != nil {
		t.Fatal(err)
	}

	assert.NoError(t, svc.HandlePayOSWebhook(context.Background(), body))
	assert.Empty(t, rec.messages)
}

func TestSetNoticesRequiresADispatcher(t *testing.T) {
	svc := service.NewService(new(MockRepo), new(MockPayOS))
	assert.Error(t, svc.SetNotices(nil, "https://rolecue.test", noticeTemplates()))
}
