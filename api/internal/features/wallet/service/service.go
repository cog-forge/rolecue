package service

import (
	"context"
	"crypto/rand"
	"fmt"
	"math"
	"math/big"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/repository"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const (
	opPayOSWebhook = "wallet.payos_webhook"
	opDepositSync  = "wallet.deposit_sync"
	opReconcile    = "wallet.reconcile_pending"
)

const (
	// reconcileMinAge leaves a fresh checkout to its webhook and return page.
	reconcileMinAge = 3 * time.Minute
	// reconcileBatch bounds the PayOS calls of one reconcile run.
	reconcileBatch = 50
)

type WalletRepository interface {
	ExecTx(ctx context.Context, fn func(q *repository.Queries) error) error
	GetWalletByUserID(ctx context.Context, userID uuid.UUID) (domain.Wallet, error)
	CreateWallet(ctx context.Context, q *repository.Queries, userID uuid.UUID) (domain.Wallet, error)
	// CreditPaidOrder adds a paid order's coins to the wallet through the shared ledger and writes no row.
	CreditPaidOrder(ctx context.Context, q *repository.Queries, userID uuid.UUID, amount int32) error
	InsertTransaction(ctx context.Context, q *repository.Queries, tx domain.Transaction) (domain.Transaction, error)
	GetTransactionByID(ctx context.Context, id uuid.UUID) (domain.Transaction, error)
	GetTransactionByPayOSOrderCode(ctx context.Context, orderCode int64) (domain.Transaction, error)
	GetTransactionByPayOSOrderCodeForUpdate(ctx context.Context, q *repository.Queries, orderCode int64) (domain.Transaction, error)
	UpdateTransactionStatus(ctx context.Context, q *repository.Queries, id uuid.UUID, status domain.TransactionStatus) (domain.Transaction, error)
	ListTransactionsByUserID(ctx context.Context, userID uuid.UUID, filter domain.TransactionFilter, limit, offset int32) ([]domain.Transaction, int64, error)
	ListCoinPackages(ctx context.Context) ([]domain.CoinPackage, error)
	GetCoinPackageByID(ctx context.Context, id uuid.UUID) (domain.CoinPackage, error)
	// Admin read-only methods (KAN-191, KAN-192, KAN-241)
	ListAdminTransactions(ctx context.Context, filter domain.AdminTransactionFilter) (domain.AdminTransactionPage, error)
	GetAdminTransactionByID(ctx context.Context, id uuid.UUID) (domain.AdminTransactionItem, error)
	GetBillingSummary(ctx context.Context, filter domain.AdminTransactionFilter) (domain.BillingSummary, error)
	// Revenue report: one window's summary, successful top-ups and new payers, and the coin totals now.
	GetRevenuePeriod(ctx context.Context, from, to time.Time) (domain.RevenuePeriodData, error)
	GetCoinTotals(ctx context.Context) (domain.CoinTotals, error)
	// Pending PayOS orders for the reconcile job.
	ListPendingDeposits(ctx context.Context, createdBefore time.Time, limit int32) ([]int64, error)
	MarkDepositChecked(ctx context.Context, orderCode int64, at time.Time) error
}

// UserExistsChecker lets payment settlement detect an erased recipient account before attempting to
// credit its wallet (which would fail with a foreign-key violation and cause PayOS to retry forever).
type UserExistsChecker interface {
	UserExists(ctx context.Context, q *repository.Queries, userID uuid.UUID) (bool, error)
}

type PayOSClient interface {
	CreatePaymentLink(ctx context.Context, req payos.CreateLinkRequest) (payos.CreateLinkResponse, error)
	VerifyWebhookData(body []byte) (*payos.WebhookData, error)
	GetPaymentLink(ctx context.Context, orderCode int64) (*payos.PaymentLink, error)
}

type Service struct {
	repo    WalletRepository
	payos   PayOSClient
	notices *notices
	rates   RateSource
}

// RateSource says how many VND one US dollar is worth now.
type RateSource interface {
	VNDPerUSD(ctx context.Context) (float64, error)
}

// SetRates supplies the exchange rate a checkout converts at. Without it no top-up can start.
func (s *Service) SetRates(rates RateSource) { s.rates = rates }

func NewService(repo WalletRepository, payos PayOSClient) *Service {
	return &Service{
		repo:  repo,
		payos: payos,
	}
}

func (s *Service) GetWallet(ctx context.Context, userID uuid.UUID) (domain.Wallet, error) {
	w, err := s.repo.GetWalletByUserID(ctx, userID)
	if err != nil {
		if apperror.IsCode(err, apperror.CodeWalletNotFound) {
			created, err := s.repo.CreateWallet(ctx, nil, userID)
			if err == nil {
				logger.FromContext(ctx).Info("wallet created", logger.Op("wallet.create"), zap.String("user_id", userID.String()))
			}
			return created, err
		}
		return domain.Wallet{}, err
	}
	return w, nil
}

func (s *Service) ListTransactions(ctx context.Context, userID uuid.UUID, filter domain.TransactionFilter, page, pageSize int32) ([]domain.Transaction, int64, error) {
	filter.Search = strings.TrimSpace(filter.Search)
	if !utf8.ValidString(filter.Search) || utf8.RuneCountInString(filter.Search) > 100 {
		return nil, 0, apperror.New(apperror.CodeValidation, "q must be at most 100 characters")
	}
	if filter.Kind != "" && !slices.Contains(domain.TransactionKinds, filter.Kind) {
		return nil, 0, apperror.New(apperror.CodeValidation, "type must be one of "+strings.Join(domain.TransactionKinds, ", "))
	}
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	if page > 10_000 {
		return []domain.Transaction{}, 0, nil
	}
	offset := (page - 1) * pageSize
	return s.repo.ListTransactionsByUserID(ctx, userID, filter, pageSize, offset)
}

func (s *Service) ListPackages(ctx context.Context) ([]domain.CoinPackage, error) {
	packages, err := s.repo.ListCoinPackages(ctx)
	if err != nil || len(packages) == 0 {
		return packages, err
	}
	rate, err := s.rate(ctx)
	if err != nil {
		return nil, err
	}
	for i := range packages {
		packages[i].PriceUSDCents = usdCents(packages[i].PriceVND, rate)
	}
	return packages, nil
}

func (s *Service) rate(ctx context.Context) (float64, error) {
	if s.rates == nil {
		return 0, apperror.New(apperror.CodePayOSError, "exchange rate unavailable, try again later")
	}
	rate, err := s.rates.VNDPerUSD(ctx)
	if err != nil {
		return 0, apperror.Wrap(apperror.CodePayOSError, "exchange rate unavailable, try again later", err)
	}
	return rate, nil
}

func usdCents(vnd int32, rate float64) int32 {
	return int32(math.Round(float64(vnd) * 100 / rate))
}

func (s *Service) CreateDepositCheckout(ctx context.Context, userID uuid.UUID, packageID uuid.UUID, returnURL, cancelURL string) (domain.DepositCheckoutResponse, error) {
	cp, err := s.repo.GetCoinPackageByID(ctx, packageID)
	if err != nil {
		return domain.DepositCheckoutResponse{}, err
	}
	if !cp.IsActive {
		return domain.DepositCheckoutResponse{}, apperror.New(apperror.CodeCoinPackageNotFound, "coin package is inactive")
	}

	// Prices are kept in VND, which PayOS collects as is. The USD figure is the one the buyer is shown at
	// the rate of this checkout, and is stored with the transaction so it never changes afterwards.
	rate, err := s.rate(ctx)
	if err != nil {
		return domain.DepositCheckoutResponse{}, err
	}
	amountVND := int(cp.PriceVND)
	cp.PriceUSDCents = usdCents(cp.PriceVND, rate)

	orderCode, err := generateOrderCode()
	if err != nil {
		return domain.DepositCheckoutResponse{}, apperror.Wrap(apperror.CodeInternal, "failed to generate order code", err)
	}

	// PayOS description has a 25-character limit; truncate by runes so multi-byte UTF-8 characters are never split.
	payosDesc := truncatePayOSDescription(cp.Name)

	// Internal transaction description stores package name and expected price for verification.
	dbDescription := fmt.Sprintf("Deposit: %s ($%d.%02d)", cp.Name, cp.PriceUSDCents/100, cp.PriceUSDCents%100)

	// Create pending transaction record first
	expectedVND := int64(amountVND)
	priceCents := int64(cp.PriceUSDCents)
	var txRecord domain.Transaction
	err = s.repo.ExecTx(ctx, func(q *repository.Queries) error {
		created, err := s.repo.InsertTransaction(ctx, q, domain.Transaction{
			From:           nil,
			To:             &userID,
			Amount:         cp.CoinAmount,
			Currency:       "USD",
			Description:    dbDescription,
			Status:         domain.StatusPending,
			PayOSOrderCode: &orderCode,
			ExpectedVND:    &expectedVND,
			PriceUSDCents:  &priceCents,
		})
		if err != nil {
			return err
		}
		txRecord = created
		return nil
	})
	if err != nil {
		return domain.DepositCheckoutResponse{}, err
	}

	expiresAt := int(time.Now().Add(PendingTopUpTTL).Unix())
	payosReq := payos.CreateLinkRequest{
		ExpiredAt:   &expiresAt,
		OrderCode:   orderCode,
		Amount:      amountVND,
		Description: payosDesc,
		ReturnURL:   returnURL,
		CancelURL:   cancelURL,
	}

	done := logger.Start(ctx, "wallet.payos_create_link", zap.Int64("order_code", orderCode), zap.String("transaction_id", txRecord.ID.String()))
	linkData, err := s.payos.CreatePaymentLink(ctx, payosReq)
	done(err)
	if err != nil {
		// The error can be ambiguous: PayOS may have created the link before our call timed out. The
		// order stays pending so a later PAID webhook or sync still credits it; the user retries with a
		// new order.
		return domain.DepositCheckoutResponse{}, apperror.Wrap(apperror.CodePayOSError, "failed to create PayOS payment link", err)
	}
	logger.FromContext(ctx).Info("deposit checkout created", logger.Op("wallet.checkout"),
		zap.String("user_id", userID.String()), zap.String("transaction_id", txRecord.ID.String()),
		zap.Int64("order_code", orderCode), zap.Int("amount", amountVND), zap.String("currency", "VND"),
		zap.Int32("price_usd_cents", cp.PriceUSDCents), zap.Float64("vnd_per_usd", rate),
		zap.Int32("coin_amount", cp.CoinAmount))

	return domain.DepositCheckoutResponse{
		CheckoutURL:   linkData.CheckoutURL,
		OrderCode:     orderCode,
		Amount:        cp.PriceUSDCents,
		CoinAmount:    cp.CoinAmount,
		TransactionID: txRecord.ID,
	}, nil
}

func (s *Service) HandlePayOSWebhook(ctx context.Context, body []byte) error {
	webhookData, err := s.payos.VerifyWebhookData(body)
	if err != nil {
		// Only the reason is logged: the body and the signature stay out of the log.
		logger.FromContext(ctx).Warn("payos webhook rejected", logger.Op(opPayOSWebhook), zap.String("reason", "signature_or_format_invalid"))
		return apperror.Wrap(apperror.CodePayOSError, "invalid webhook signature or format", err)
	}
	orderCode := webhookData.Data.OrderCode

	done := logger.Start(ctx, "wallet.payos_get_link", zap.Int64("order_code", orderCode))
	payment, err := s.payos.GetPaymentLink(ctx, orderCode)
	done(err)
	if err != nil {
		return apperror.Wrap(apperror.CodePayOSError, "failed to get PayOS payment link", err)
	}

	if payment.OrderCode != orderCode {
		logger.FromContext(ctx).Warn("payos webhook rejected", logger.Op(opPayOSWebhook),
			zap.String("reason", "order_code_mismatch"), zap.Int64("order_code", orderCode), zap.Int64("link_order_code", payment.OrderCode))
		return apperror.New(apperror.CodePayOSError, "payos order code mismatch")
	}

	var before, updated domain.Transaction
	err = s.repo.ExecTx(ctx, func(q *repository.Queries) error {
		txRecord, err := s.repo.GetTransactionByPayOSOrderCodeForUpdate(ctx, q, orderCode)
		if err != nil {
			if apperror.IsCode(err, apperror.CodeTransactionNotFound) {
				logger.FromContext(ctx).Warn("payos webhook rejected", logger.Op(opPayOSWebhook),
					zap.String("reason", "unknown_order"), zap.Int64("order_code", orderCode))
			}
			return err
		}

		if !canSettle(txRecord, payment) {
			// Already processed — idempotent, do nothing.
			logger.FromContext(ctx).Info("payos webhook replay ignored", logger.Op(opPayOSWebhook),
				zap.String("reason", "already_processed"), zap.Int64("order_code", orderCode),
				zap.String("transaction_id", txRecord.ID.String()), zap.String("status", string(txRecord.Status)))
			return nil
		}

		res, err := s.processPaymentStatus(ctx, q, txRecord, payment, true)
		if err != nil {
			return err
		}
		before, updated = txRecord, res
		return nil
	})
	if err != nil {
		return err
	}
	if updated.Status != before.Status {
		logDepositSettled(ctx, opPayOSWebhook, before.Status, updated, payment)
		s.notifyDeposit(ctx, updated, payment)
	}
	return nil
}

// canSettle reports whether the fetched payment may still move the order, read under its row lock. A top-up
// failed or cancelled here that PayOS reports paid is still credited: the money arrived. Success is final.
func canSettle(order domain.Transaction, payment *payos.PaymentLink) bool {
	switch order.Status {
	case domain.StatusPending:
		return true
	case domain.StatusFailed, domain.StatusCancelled:
		return payment.Status == payos.PaymentLinkStatusPaid
	}
	return false
}

// logDepositSettled records a top-up whose status changed. Identifiers, amounts and statuses only.
func logDepositSettled(ctx context.Context, op string, from domain.TransactionStatus, tx domain.Transaction, payment *payos.PaymentLink) {
	fields := []zap.Field{logger.Op(op), logger.String("transaction_id", tx.ID.String()),
		zap.Int64("order_code", payment.OrderCode), zap.String("from_status", string(from)),
		zap.String("to_status", string(tx.Status)), zap.Int("amount", payment.AmountPaid), zap.String("currency", "VND"),
		zap.Int32("coin_amount", tx.Amount)}
	if tx.To != nil {
		fields = append(fields, zap.String("user_id", tx.To.String()))
	}
	logger.FromContext(ctx).Info("deposit status changed", fields...)
}

// logPaymentRejected records a paid link whose amounts do not match the order.
func logPaymentRejected(ctx context.Context, op, reason string, payment *payos.PaymentLink, expectedVND int) {
	logger.FromContext(ctx).Warn("payos payment rejected", logger.Op(op), zap.String("reason", reason),
		zap.Int64("order_code", payment.OrderCode), zap.Int("amount", payment.Amount),
		zap.Int("amount_paid", payment.AmountPaid), zap.Int("expected_amount", expectedVND), zap.String("currency", "VND"))
}

// SyncDepositStatus checks authoritative PayOS payment status and reconciles the transaction.
func (s *Service) SyncDepositStatus(ctx context.Context, userID uuid.UUID, orderCode int64) (domain.Transaction, error) {
	if orderCode <= 0 {
		return domain.Transaction{}, apperror.New(apperror.CodeValidation, "invalid order code")
	}

	txRecord, err := s.repo.GetTransactionByPayOSOrderCode(ctx, orderCode)
	if err != nil {
		return domain.Transaction{}, err
	}

	if txRecord.To == nil || *txRecord.To != userID {
		return domain.Transaction{}, apperror.New(apperror.CodeForbidden, "transaction does not belong to user")
	}

	if txRecord.Status == domain.StatusSuccess {
		return txRecord, nil
	}

	payment, err := s.fetchPaymentLink(ctx, orderCode)
	if err != nil {
		if txRecord.Status != domain.StatusPending {
			// Only a late payment could change a closed order, so an unreadable link leaves its stored state.
			logger.FromContext(ctx).Warn("closed deposit not checked for a late payment", logger.Op(opDepositSync),
				zap.Int64("order_code", orderCode), logger.Cause(err))
			return txRecord, nil
		}
		return domain.Transaction{}, err
	}
	return s.settleOrder(ctx, opDepositSync, orderCode, payment)
}

// fetchPaymentLink reads the authoritative state of one order from PayOS.
func (s *Service) fetchPaymentLink(ctx context.Context, orderCode int64) (*payos.PaymentLink, error) {
	payment, err := s.payos.GetPaymentLink(ctx, orderCode)
	if err != nil {
		return nil, apperror.Wrap(apperror.CodePayOSError, "failed to get PayOS payment link", err)
	}
	if payment.OrderCode != orderCode {
		return nil, apperror.New(apperror.CodePayOSError, "payos order code mismatch")
	}
	return payment, nil
}

// settleOrder applies a fetched payment link to the order under its row lock. An order the payment can no
// longer move is returned unchanged; only the call that moves it logs and emails.
func (s *Service) settleOrder(ctx context.Context, op string, orderCode int64, payment *payos.PaymentLink) (domain.Transaction, error) {
	var before, updatedTx domain.Transaction
	err := s.repo.ExecTx(ctx, func(q *repository.Queries) error {
		lockedTx, err := s.repo.GetTransactionByPayOSOrderCodeForUpdate(ctx, q, orderCode)
		if err != nil {
			return err
		}

		before, updatedTx = lockedTx, lockedTx
		if !canSettle(lockedTx, payment) {
			return nil
		}

		res, err := s.processPaymentStatus(ctx, q, lockedTx, payment, false)
		if err != nil {
			return err
		}
		updatedTx = res
		return nil
	})
	if err != nil {
		return domain.Transaction{}, err
	}
	if updatedTx.Status != before.Status {
		logDepositSettled(ctx, op, before.Status, updatedTx, payment)
		s.notifyDeposit(ctx, updatedTx, payment)
	}

	return updatedTx, nil
}

func (s *Service) processPaymentStatus(
	ctx context.Context,
	q *repository.Queries,
	txRecord domain.Transaction,
	payment *payos.PaymentLink,
	isWebhook bool,
) (domain.Transaction, error) {
	op := opDepositSync
	if isWebhook {
		op = opPayOSWebhook
	}
	switch payment.Status {
	case payos.PaymentLinkStatusPaid:
		if payment.Amount <= 0 || payment.AmountPaid < payment.Amount {
			logPaymentRejected(ctx, op, "amount_invalid_or_underpaid", payment, 0)
			return domain.Transaction{}, apperror.New(apperror.CodePayOSError, "payment amount is invalid or underpaid")
		}
		if txRecord.ExpectedVND != nil && int64(payment.AmountPaid) < *txRecord.ExpectedVND {
			expectedVND := int(*txRecord.ExpectedVND)
			logPaymentRejected(ctx, op, "amount_below_expected", payment, expectedVND)
			return domain.Transaction{}, apperror.New(apperror.CodePayOSError, fmt.Sprintf("amount paid %d VND is less than expected %d VND", payment.AmountPaid, expectedVND))
		}
		// Payment confirmed by PayOS. If the recipient erased their account while the payment was in
		// flight, mark the order failed and log for manual reconciliation instead of failing on the
		// wallets.user_id foreign key constraint.
		if txRecord.To != nil {
			if checker, ok := s.repo.(UserExistsChecker); ok {
				exists, err := checker.UserExists(ctx, q, *txRecord.To)
				if err != nil {
					return domain.Transaction{}, err
				}
				if !exists {
					if txRecord.Status == domain.StatusFailed {
						return txRecord, nil // a redelivery: already closed for reconciliation
					}
					logger.FromContext(ctx).Error("payos paid order recipient account was erased; marked failed for reconciliation",
						logger.Op(op),
						zap.Int64("order_code", payment.OrderCode),
						zap.String("transaction_id", txRecord.ID.String()),
						zap.String("user_id", txRecord.To.String()),
						zap.Int32("amount_coins", txRecord.Amount),
						zap.Int("amount_vnd", payment.AmountPaid),
					)
					return s.repo.UpdateTransactionStatus(ctx, q, txRecord.ID, domain.StatusFailed)
				}
			}
		}
		updated, err := s.repo.UpdateTransactionStatus(ctx, q, txRecord.ID, domain.StatusSuccess)
		if err != nil {
			return domain.Transaction{}, err
		}
		if txRecord.To != nil {
			// The VND order row is the record of this top-up, so the ledger only moves the balance.
			if err := s.repo.CreditPaidOrder(ctx, q, *txRecord.To, txRecord.Amount); err != nil {
				return domain.Transaction{}, err
			}
		}
		return updated, nil
	case payos.PaymentLinkStatusCancelled:
		// PayOS signals payment was cancelled by the user.
		return s.repo.UpdateTransactionStatus(ctx, q, txRecord.ID, domain.StatusCancelled)
	case payos.PaymentLinkStatusExpired, payos.PaymentLinkStatusFailed:
		// Terminal failure states.
		return s.repo.UpdateTransactionStatus(ctx, q, txRecord.ID, domain.StatusFailed)
	case payos.PaymentLinkStatusUnderpaid:
		// Insufficient amount transferred by user.
		return s.repo.UpdateTransactionStatus(ctx, q, txRecord.ID, domain.StatusFailed)
	case payos.PaymentLinkStatusPending, payos.PaymentLinkStatusProcessing:
		// Transient in-progress states: for webhook, return error to allow retry; for client sync, return current record.
		if isWebhook {
			logger.FromContext(ctx).Info("payos webhook deferred", logger.Op(op), zap.String("reason", "payment_in_progress"),
				zap.Int64("order_code", payment.OrderCode), zap.Any("status", payment.Status))
			return domain.Transaction{}, apperror.New(apperror.CodePayOSError, fmt.Sprintf("payment is in progress (status: %s)", payment.Status))
		}
		return txRecord, nil
	default:
		// Unknown status: do not mark failed destructively.
		logger.FromContext(ctx).Warn("payos payment status unhandled", logger.Op(op), zap.String("reason", "unknown_status"),
			zap.Int64("order_code", payment.OrderCode), zap.Any("status", payment.Status))
		return domain.Transaction{}, apperror.New(apperror.CodePayOSError, fmt.Sprintf("unhandled payment link status: %s", payment.Status))
	}
}

// generateOrderCode produces a cryptographically random positive int64
// suitable for use as a PayOS orderCode. The range is [100_000_000_000,
// 999_999_999_999] (12 digits), giving ~900 billion distinct values and
// negligible collision probability.
func generateOrderCode() (int64, error) {
	const (
		min    int64 = 100_000_000_000
		range_ int64 = 899_999_999_999
	)
	nBig, err := rand.Int(rand.Reader, big.NewInt(range_))
	if err != nil {
		return 0, err
	}
	return min + nBig.Int64(), nil
}

// ValidateAdminFilter validates and normalizes read-only Admin billing/revenue filter parameters.
func ValidateAdminFilter(filter *domain.AdminTransactionFilter, maxPageSize int) error {
	if maxPageSize <= 0 {
		maxPageSize = 100
	}
	if filter.Page == 0 {
		filter.Page = 1
	}
	if filter.Page < 1 || filter.Page > 10_000 {
		return apperror.New(apperror.CodeValidation, "page must be between 1 and 10000")
	}
	if filter.PageSize == 0 {
		filter.PageSize = 20
	}
	if filter.PageSize < 1 || filter.PageSize > maxPageSize {
		return apperror.New(apperror.CodeValidation, fmt.Sprintf("page_size must be between 1 and %d", maxPageSize))
	}

	status := strings.ToLower(strings.TrimSpace(filter.Status))
	switch status {
	case "", string(domain.StatusPending), string(domain.StatusSuccess), string(domain.StatusFailed), string(domain.StatusCancelled):
		filter.Status = status
	default:
		return apperror.New(apperror.CodeValidation, "invalid status filter: must be pending, success, failed, or cancelled")
	}

	txType := strings.ToLower(strings.TrimSpace(filter.Type))
	switch txType {
	case "", "topup", "spend", "refund", "adjustment", "trade":
		filter.Type = txType
	default:
		return apperror.New(apperror.CodeValidation, "invalid type filter: must be topup, spend, refund, adjustment, or trade")
	}

	sortBy := strings.ToLower(strings.TrimSpace(filter.SortBy))
	switch sortBy {
	case "", "created_at":
		filter.SortBy = "created_at"
	case "id", "amount", "coins", "status":
		filter.SortBy = sortBy
	default:
		return apperror.New(apperror.CodeValidation, "invalid sort_by: must be created_at, id, amount, coins, or status")
	}

	sortOrder := strings.ToLower(strings.TrimSpace(filter.SortOrder))
	switch sortOrder {
	case "", "desc":
		filter.SortOrder = "desc"
	case "asc":
		filter.SortOrder = "asc"
	default:
		return apperror.New(apperror.CodeValidation, "invalid sort_order: must be asc or desc")
	}

	if filter.AmountMin != nil && *filter.AmountMin < 0 {
		return apperror.New(apperror.CodeValidation, "amount_min cannot be negative")
	}
	if filter.AmountMax != nil && *filter.AmountMax < 0 {
		return apperror.New(apperror.CodeValidation, "amount_max cannot be negative")
	}
	if filter.AmountMin != nil && filter.AmountMax != nil && *filter.AmountMin > *filter.AmountMax {
		return apperror.New(apperror.CodeValidation, "amount_min cannot be greater than amount_max")
	}
	if filter.DateFrom != nil && filter.DateTo != nil && !filter.DateFrom.Before(*filter.DateTo) {
		return apperror.New(apperror.CodeValidation, "date_from must be before date_to")
	}

	filter.Search = strings.TrimSpace(filter.Search)
	filter.PackageName = strings.TrimSpace(filter.PackageName)
	return nil
}

func (s *Service) GetBillingSummary(ctx context.Context, filter domain.AdminTransactionFilter) (domain.BillingSummary, error) {
	if err := ValidateAdminFilter(&filter, 100); err != nil {
		return domain.BillingSummary{}, err
	}
	return s.repo.GetBillingSummary(ctx, filter)
}

func (s *Service) ListBillingTransactions(ctx context.Context, filter domain.AdminTransactionFilter) (domain.AdminTransactionPage, error) {
	if err := ValidateAdminFilter(&filter, 5000); err != nil {
		return domain.AdminTransactionPage{}, err
	}
	return s.repo.ListAdminTransactions(ctx, filter)
}

func (s *Service) GetBillingTransaction(ctx context.Context, id uuid.UUID) (domain.AdminTransactionItem, error) {
	return s.repo.GetAdminTransactionByID(ctx, id)
}

// truncatePayOSDescription enforces PayOS's 25-character description limit on rune boundaries so
// multi-byte UTF-8 package names (e.g. Vietnamese) are never split mid-character.
func truncatePayOSDescription(name string) string {
	runes := []rune(name)
	if len(runes) > 25 {
		return string(runes[:25])
	}
	return name
}
