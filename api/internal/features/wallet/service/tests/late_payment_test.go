package tests

import (
	"context"
	"errors"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// erasedOrderRepo keeps the status of one order whose owner erased the account, so redeliveries see it change.
type erasedOrderRepo struct {
	*MockRepo
	order   domain.Transaction
	updates int
}

func (r *erasedOrderRepo) UserExists(context.Context, *repository.Queries, uuid.UUID) (bool, error) {
	return false, nil
}

func (r *erasedOrderRepo) UserContact(context.Context, uuid.UUID) (domain.Contact, error) {
	return domain.Contact{Name: "Gone", Email: "gone@example.test", Role: "candidate"}, nil
}

func (r *erasedOrderRepo) GetTransactionByPayOSOrderCodeForUpdate(context.Context, *repository.Queries, int64) (domain.Transaction, error) {
	return r.order, nil
}

func (r *erasedOrderRepo) UpdateTransactionStatus(_ context.Context, _ *repository.Queries, _ uuid.UUID, status domain.TransactionStatus) (domain.Transaction, error) {
	r.updates++
	r.order.Status = status
	return r.order, nil
}

// PayOS redelivers a paid webhook. For an erased recipient only the delivery that closes the order is logged
// and notified; the order never becomes a credit.
func TestRedeliveredWebhookForAnErasedRecipientIsReportedOnce(t *testing.T) {
	for _, from := range []domain.TransactionStatus{domain.StatusPending, domain.StatusCancelled} {
		t.Run(string(from), func(t *testing.T) {
			ctx, logs := observedContext()
			userID, body := uuid.New(), []byte(`{}`)
			payload := &payos.WebhookData{Code: "00", Success: true}
			payload.Data.OrderCode = noticeOrder
			gateway := new(MockPayOS)
			gateway.On("VerifyWebhookData", body).Return(payload, nil)
			gateway.On("GetPaymentLink", mock.Anything, noticeOrder).Return(&payos.PaymentLink{
				OrderCode: noticeOrder, Amount: 50000, AmountPaid: 50000, Status: payos.PaymentLinkStatusPaid}, nil)
			repo := &erasedOrderRepo{MockRepo: new(MockRepo), order: domain.Transaction{
				ID: uuid.New(), To: &userID, Amount: 100, Status: from, PayOSOrderCode: ptr(noticeOrder)}}
			svc, rec := service.NewService(repo, gateway), &mailRecorder{}
			require.NoError(t, svc.SetNotices(rec, "https://rolecue.test", noticeTemplates()))

			for range 3 {
				require.NoError(t, svc.HandlePayOSWebhook(ctx, body))
			}
			require.Equal(t, domain.StatusFailed, repo.order.Status)
			require.Equal(t, 1, repo.updates)
			require.Len(t, rec.messages, 1)
			require.Equal(t, 1, logs.FilterMessage("payos paid order recipient account was erased; marked failed for reconciliation").Len())
			changed := logs.FilterMessage("deposit status changed").All()
			require.Len(t, changed, 1)
			require.Equal(t, string(from), changed[0].ContextMap()["from_status"])
			repo.AssertNotCalled(t, "CreditPaidOrder", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
		})
	}
}

// A closed order used to answer without PayOS. An outage must not turn that answer into an error.
func TestSyncOfAClosedOrderSurvivesAPayOSOutage(t *testing.T) {
	userID := uuid.New()
	closed := domain.Transaction{ID: uuid.New(), To: &userID, Amount: 100, Status: domain.StatusCancelled, PayOSOrderCode: ptr(noticeOrder)}
	repo, gateway := new(MockRepo), new(MockPayOS)
	repo.On("GetTransactionByPayOSOrderCode", mock.Anything, noticeOrder).Return(closed, nil)
	gateway.On("GetPaymentLink", mock.Anything, noticeOrder).Return((*payos.PaymentLink)(nil), errors.New("payos unavailable"))

	got, err := service.NewService(repo, gateway).SyncDepositStatus(context.Background(), userID, noticeOrder)
	require.NoError(t, err)
	require.Equal(t, closed, got)
	gateway.AssertCalled(t, "GetPaymentLink", mock.Anything, noticeOrder)
}
