package tests

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
)

// goneRecipientRepo answers the existence check for a recipient who erased the account after paying.
type goneRecipientRepo struct {
	*MockRepo
	exists bool
}

func (r goneRecipientRepo) UserExists(context.Context, *repository.Queries, uuid.UUID) (bool, error) {
	return r.exists, nil
}

// ARC-17: a PAID webhook that arrives after the recipient erased the account must close the order as failed
// (for manual reconciliation) instead of crediting a wallet that has no user, which fails on the foreign key
// and makes PayOS retry for nothing.
func TestPaidWebhookForAnErasedRecipientFailsTheOrderWithoutCrediting(t *testing.T) {
	ctx, logs := observedContext()
	mockRepo, mockPayOS := new(MockRepo), new(MockPayOS)
	userID := uuid.New()
	body := []byte(`{}`)
	txID := paidWebhook(mockRepo, mockPayOS, body, userID, 50000)
	mockRepo.On("UpdateTransactionStatus", mock.Anything, (*repository.Queries)(nil), txID, domain.StatusFailed).Return(domain.Transaction{
		ID: txID, To: &userID, Amount: 100, Status: domain.StatusFailed,
	}, nil)

	if err := service.NewService(goneRecipientRepo{MockRepo: mockRepo}, mockPayOS).HandlePayOSWebhook(ctx, body); err != nil {
		t.Fatal(err)
	}
	mockRepo.AssertNotCalled(t, "CreditPaidOrder", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	mockRepo.AssertCalled(t, "UpdateTransactionStatus", mock.Anything, (*repository.Queries)(nil), txID, domain.StatusFailed)
	if len(logs.FilterMessage("payos paid order recipient account was erased; marked failed for reconciliation").All()) != 1 {
		t.Fatalf("the reconciliation log is missing:\n%s", renderLogs(logs))
	}
}

func TestPaidWebhookForAnExistingRecipientStillCredits(t *testing.T) {
	ctx, _ := observedContext()
	mockRepo, mockPayOS := new(MockRepo), new(MockPayOS)
	userID := uuid.New()
	body := []byte(`{}`)
	txID := paidWebhook(mockRepo, mockPayOS, body, userID, 50000)
	mockRepo.On("UpdateTransactionStatus", mock.Anything, (*repository.Queries)(nil), txID, domain.StatusSuccess).Return(domain.Transaction{
		ID: txID, To: &userID, Amount: 100, Status: domain.StatusSuccess,
	}, nil)
	mockRepo.On("CreditPaidOrder", mock.Anything, (*repository.Queries)(nil), userID, int32(100)).Return(nil)

	if err := service.NewService(goneRecipientRepo{MockRepo: mockRepo, exists: true}, mockPayOS).HandlePayOSWebhook(ctx, body); err != nil {
		t.Fatal(err)
	}
	mockRepo.AssertCalled(t, "CreditPaidOrder", mock.Anything, (*repository.Queries)(nil), userID, int32(100))
}
