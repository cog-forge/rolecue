package service

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"go.uber.org/zap"
)

const (
	// PendingTopUpTTL is how long a top-up may wait for payment. The PayOS link expires at the same time.
	PendingTopUpTTL = 30 * time.Minute
	// PendingTopUpUnreadableTTL is how long an order PayOS cannot be asked about stays pending before it is failed.
	PendingTopUpUnreadableTTL = 24 * time.Hour
	// pendingTopUpBatch bounds the PayOS calls of one pass.
	pendingTopUpBatch = 50
	opPendingExpiry   = "wallet.expire_pending"
)

// PendingTopUpRepository is the optional read the expiry pass needs. The Repository implementation provides it.
type PendingTopUpRepository interface {
	ListPendingTopUps(ctx context.Context, createdBefore time.Time, limit int32) ([]domain.Transaction, error)
}

// PaymentLinkCanceller closes a PayOS link so an order that is failed here can no longer be paid.
type PaymentLinkCanceller interface {
	CancelPaymentLink(ctx context.Context, orderCode int64, reason *string) (*payos.PaymentLink, error)
}

// ExpirePendingTopUps settles the top-ups that waited longer than PendingTopUpTTL and reports how many left
// pending. PayOS stays the authority: a paid order is credited, an open link is cancelled before the order is
// failed, and an order PayOS is still processing is left alone. One order's failure never stops the pass.
func (s *Service) ExpirePendingTopUps(ctx context.Context, now time.Time) (int, error) {
	repo, ok := s.repo.(PendingTopUpRepository)
	if !ok {
		return 0, nil
	}
	orders, err := repo.ListPendingTopUps(ctx, now.Add(-PendingTopUpTTL), pendingTopUpBatch)
	if err != nil {
		return 0, err
	}
	settled := 0
	for _, order := range orders {
		if order.PayOSOrderCode == nil {
			continue
		}
		done, err := s.expireTopUp(ctx, *order.PayOSOrderCode, now.Sub(order.CreatedAt))
		if err != nil {
			logger.FromContext(ctx).Warn("pending top-up not settled", logger.Op(opPendingExpiry),
				zap.Int64("order_code", *order.PayOSOrderCode), logger.Cause(err))
			continue
		}
		if done {
			settled++
		}
	}
	return settled, nil
}

func (s *Service) expireTopUp(ctx context.Context, orderCode int64, age time.Duration) (bool, error) {
	payment, err := s.payos.GetPaymentLink(ctx, orderCode)
	if err != nil {
		if age < PendingTopUpUnreadableTTL {
			return false, err
		}
		payment = &payos.PaymentLink{OrderCode: orderCode, Status: payos.PaymentLinkStatusExpired}
	}
	switch payment.Status {
	case payos.PaymentLinkStatusProcessing:
		return false, nil
	case payos.PaymentLinkStatusPending:
		canceller, ok := s.payos.(PaymentLinkCanceller)
		if !ok {
			return false, nil
		}
		reason := "payment window expired"
		if _, err := canceller.CancelPaymentLink(ctx, orderCode, &reason); err != nil {
			return false, err
		}
		payment.Status = payos.PaymentLinkStatusExpired
	}

	var updated domain.Transaction
	settled := false
	err = s.repo.ExecTx(ctx, func(q *repository.Queries) error {
		locked, err := s.repo.GetTransactionByPayOSOrderCodeForUpdate(ctx, q, orderCode)
		if err != nil {
			return err
		}
		if locked.Status != domain.StatusPending {
			return nil
		}
		updated, err = s.processPaymentStatus(ctx, q, locked, payment, false)
		if err != nil {
			return err
		}
		settled = updated.Status != domain.StatusPending
		return nil
	})
	if err != nil {
		return false, err
	}
	if settled {
		logDepositSettled(ctx, opPendingExpiry, domain.StatusPending, updated, payment)
		s.notifyDeposit(ctx, updated, payment)
	}
	return settled, nil
}
