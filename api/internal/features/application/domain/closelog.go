package domain

import (
	"context"
	"sync"

	"github.com/google/uuid"
)

// ClosedPosting is a posting the call just moved from intake_closed to closed, with the coins that close
// refunded to its Recruiter (zero when every slot was used or the posting was never funded).
type ClosedPosting struct {
	PostingID     uuid.UUID
	RefundedCoins int32
}

// CloseLog collects the postings one service call closed. The close runs inside a repository transaction,
// where nothing may be emailed yet, so the transaction records it here and the service announces it after
// the transaction returned without an error (a rolled-back close is never announced).
type CloseLog struct {
	mu    sync.Mutex
	items []ClosedPosting
}

type closeLogKey struct{}

// NewCloseLog returns ctx carrying a fresh log, and the log.
func NewCloseLog(ctx context.Context) (context.Context, *CloseLog) {
	log := &CloseLog{}
	return context.WithValue(ctx, closeLogKey{}, log), log
}

// RecordClose notes a closed posting in the log of ctx. Without a log it does nothing. A posting closes
// once, so a transaction the database retried and ran again records it once.
func RecordClose(ctx context.Context, postingID uuid.UUID, refundedCoins int32) {
	log, ok := ctx.Value(closeLogKey{}).(*CloseLog)
	if !ok {
		return
	}
	log.mu.Lock()
	defer log.mu.Unlock()
	for _, item := range log.items {
		if item.PostingID == postingID {
			return
		}
	}
	log.items = append(log.items, ClosedPosting{PostingID: postingID, RefundedCoins: refundedCoins})
}

// Closed returns the recorded postings in the order they closed.
func (l *CloseLog) Closed() []ClosedPosting {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]ClosedPosting(nil), l.items...)
}
