package service

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"go.uber.org/zap"
)

// ReconcilePending asks PayOS about pending top-ups that no webhook or return page settled, and settles them
// through the same processPaymentStatus. It returns how many left pending. One order failing is logged and
// does not stop the others; the next run tries again.
func (s *Service) ReconcilePending(ctx context.Context, now time.Time) (int, error) {
	codes, err := s.repo.ListPendingDeposits(ctx, now.Add(-reconcileMinAge), reconcileBatch)
	if err != nil {
		return 0, err
	}
	settledCount := 0
	for _, orderCode := range codes {
		if err := ctx.Err(); err != nil {
			return settledCount, err
		}
		settled, err := s.reconcileOrder(ctx, orderCode, now)
		if err != nil {
			logger.FromContext(ctx).Warn("pending deposit not reconciled", logger.Op(opReconcile),
				zap.Int64("order_code", orderCode), logger.Cause(err))
			continue
		}
		if settled {
			settledCount++
		}
	}
	return settledCount, nil
}

func (s *Service) reconcileOrder(ctx context.Context, orderCode int64, now time.Time) (bool, error) {
	// Marked first, so an order PayOS cannot answer for does not hold the front of the queue.
	if err := s.repo.MarkDepositChecked(ctx, orderCode, now); err != nil {
		return false, err
	}
	payment, err := s.fetchPaymentLink(ctx, orderCode)
	if err != nil {
		return false, err
	}
	updated, err := s.settlePending(ctx, opReconcile, orderCode, payment)
	if err != nil {
		return false, err
	}
	return updated.Status != domain.StatusPending, nil
}
