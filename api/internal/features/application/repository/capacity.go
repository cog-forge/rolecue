package repository

import (
	"context"
	"fmt"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/features/application/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/zap"
)

// GetCapacity reads the interview capacity of a posting the Recruiter owns. It takes the posting
// lock, so the slot, the approvals and the consumed count are read from one consistent state. A
// posting that is not theirs, or does not exist, is job posting not found.
func (r *Repository) GetCapacity(ctx context.Context, recruiterID, postingID uuid.UUID) (domain.CapacityState, error) {
	var state domain.CapacityState
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		posting, err := q.LockOwnedPosting(ctx, LockOwnedPostingParams{ID: postingID, RecruiterID: recruiterID})
		if err != nil {
			return postingError(err)
		}
		price, err := r.postingSlotPrice(ctx, tx, recruiterID, posting.InterviewSlot, posting.InterviewSlotPrice)
		if err != nil {
			return err
		}
		state, err = capacityState(ctx, q, postingID, posting.Status, posting.InterviewSlot, price)
		return err
	})
	if err != nil {
		return domain.CapacityState{}, internal(err)
	}
	return state, nil
}

// FundCapacity buys slots interview slots for a posting the Recruiter owns, at the current slot price, in one
// transaction with the slot write (R2). Under the posting lock:
//   - a posting already funded with the same count returns its current state and charges nothing;
//   - a posting funded with another count is INTERVIEW_CAPACITY_ALREADY_FUNDED;
//   - a posting that is not open is INTAKE_NOT_OPEN;
//   - otherwise the Recruiter's wallet is debited first, then interview_slot is set. A low balance
//     returns INSUFFICIENT_BALANCE and rolls the whole call back.
func (r *Repository) FundCapacity(ctx context.Context, recruiterID, postingID uuid.UUID, slots int32, shownPrice ...int32) (domain.CapacityState, error) {
	var state domain.CapacityState
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		posting, err := q.LockOwnedPosting(ctx, LockOwnedPostingParams{ID: postingID, RecruiterID: recruiterID})
		if err != nil {
			return postingError(err)
		}
		status, slot := posting.Status, posting.InterviewSlot
		price, err := r.postingSlotPrice(ctx, tx, recruiterID, slot, posting.InterviewSlotPrice)
		if err != nil {
			return err
		}
		if slot != nil {
			if *slot != slots {
				return domain.ErrCapacityAlreadyFunded
			}
			logger.FromContext(ctx).Info("interview capacity funding replayed", logger.Op("application.fund_capacity"),
				zap.String("reason", "already_funded"), zap.String("posting_id", postingID.String()), zap.Int32("slots", slots))
		} else {
			if status != "open" {
				return domain.ErrIntakeNotOpen
			}
			// Nobody is charged an amount they did not confirm: the Admin may have changed the price meanwhile.
			if len(shownPrice) > 0 && shownPrice[0] != price {
				return apperror.New(apperror.CodePriceChanged, "the price per slot has changed; check the new total and confirm again")
			}
			description := fmt.Sprintf("Interview capacity of job posting %s: %s, %d slots", postingID, ledgerTitle(posting.Title), slots)
			if err := ledger.Debit(ctx, tx, recruiterID, slots*price, description); err != nil {
				return err
			}
			written, err := q.SetInterviewSlot(ctx, SetInterviewSlotParams{ID: postingID, InterviewSlot: &slots, InterviewSlotPrice: &price})
			if err != nil {
				return internal(err)
			}
			if written != 1 {
				return apperror.New(apperror.CodeInternal, "interview capacity was not written")
			}
			logger.FromContext(ctx).Info("interview capacity funding applied in transaction", logger.Op("application.fund_capacity"),
				zap.String("posting_id", postingID.String()), zap.String("user_id", recruiterID.String()),
				zap.Int32("slots", slots), zap.Int32("price", price), zap.Int32("amount", slots*price), zap.String("currency", ledger.Currency))
			slot = &slots
		}
		state, err = capacityState(ctx, q, postingID, status, slot, price)
		return err
	})
	if err != nil {
		return domain.CapacityState{}, internal(err)
	}
	return state, nil
}

// maxLedgerTitle keeps one long title from swamping a transaction row.
const maxLedgerTitle = 120

// ledgerTitle is the posting title as one line for a ledger description, so a recruiter can tell
// the posting apart in the transaction list. The id stays in the text for tracing.
func ledgerTitle(title string) string {
	line := strings.Join(strings.Fields(title), " ")
	if runes := []rune(line); len(runes) > maxLedgerTitle {
		line = string(runes[:maxLedgerTitle-1]) + "…"
	}
	return line
}

// refundUnusedCapacity credits the Recruiter for the slots no interview used, at the terminal close
// (R5). It runs once per posting because the caller only calls it on the intake_closed to closed
// change, under the posting lock. An unfunded posting, or one whose slots were all consumed, creates
// no wallet row and no transaction row.
func refundUnusedCapacity(ctx context.Context, q *Queries, postingID uuid.UUID) (int32, error) {
	basis, err := q.GetPostingRefundBasis(ctx, postingID)
	if err != nil {
		return 0, internal(err)
	}
	if basis.InterviewSlot == nil {
		return 0, nil
	}
	consumed, err := q.CountConsumedInterviews(ctx, postingID)
	if err != nil {
		return 0, internal(err)
	}
	unused := int64(*basis.InterviewSlot) - consumed
	if unused <= 0 {
		return 0, nil
	}
	description := fmt.Sprintf("Refund of unused interview capacity of job posting %s: %s, %d slots", postingID, ledgerTitle(basis.Title), unused)
	// The price each slot was funded at, never the current setting: an Admin price change in between must not
	// mint or burn coins. NULL is a posting funded when the price was always 1.
	price := domain.LegacyInterviewSlotPrice
	if basis.InterviewSlotPrice != nil {
		price = *basis.InterviewSlotPrice
	}
	coins := int32(unused) * price
	if err := ledger.Credit(ctx, q.db, basis.RecruiterID, coins, description); err != nil {
		return 0, err
	}
	logger.FromContext(ctx).Info("interview capacity refund applied in transaction", logger.Op("application.refund"),
		zap.String("posting_id", postingID.String()), zap.String("user_id", basis.RecruiterID.String()),
		zap.Int64("unused_slots", unused), zap.Int32("amount", coins), zap.String("currency", ledger.Currency))
	return coins, nil
}

// capacityState counts the approvals and consumed interviews of a locked posting and builds the
// state from them. The caller holds the posting lock.
func capacityState(ctx context.Context, q *Queries, postingID uuid.UUID, status string, slot *int32, price int32) (domain.CapacityState, error) {
	approvals, err := q.CountCVApprovals(ctx, postingID)
	if err != nil {
		return domain.CapacityState{}, internal(err)
	}
	consumed, err := q.CountConsumedInterviews(ctx, postingID)
	if err != nil {
		return domain.CapacityState{}, internal(err)
	}
	return domain.NewCapacityState(domain.CapacityInput{
		PostingStatus: status, InterviewSlot: slot, CVApprovals: approvals, Consumed: consumed, PricePerSlot: price,
	}), nil
}
