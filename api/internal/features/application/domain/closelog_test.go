package domain

import (
	"context"
	"testing"

	"github.com/google/uuid"
)

func TestCloseLogRecordsClosedPostingsOncePerPosting(t *testing.T) {
	ctx, log := NewCloseLog(context.Background())
	first, second := uuid.New(), uuid.New()

	RecordClose(ctx, first, 5)
	RecordClose(ctx, second, 0)
	RecordClose(ctx, first, 5) // a retried transaction records the same close again

	got := log.Closed()
	if len(got) != 2 || got[0] != (ClosedPosting{PostingID: first, RefundedCoins: 5}) || got[1] != (ClosedPosting{PostingID: second}) {
		t.Fatalf("Closed() = %+v, want the two postings once each in order", got)
	}
}

func TestRecordCloseWithoutALogIsANoOp(t *testing.T) {
	RecordClose(context.Background(), uuid.New(), 3) // must not panic
	if _, log := NewCloseLog(context.Background()); len(log.Closed()) != 0 {
		t.Fatalf("a new log is empty, got %+v", log.Closed())
	}
}
