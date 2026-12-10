package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

// Ledger is the store the recorder writes to: every finished call is followed by the threshold check. The check
// runs after the call's own commit, so concurrent calls cannot both miss the crossing.
type Ledger struct {
	aiusage.Store
	alerts *Alerts
}

func NewLedger(store aiusage.Store, alerts *Alerts) *Ledger {
	return &Ledger{Store: store, alerts: alerts}
}

// Finish closes the call and then raises the month's alert if this call reached the threshold.
func (l *Ledger) Finish(ctx context.Context, c aiusage.Completion) error {
	if err := l.Store.Finish(ctx, c); err != nil {
		return err
	}
	return l.alerts.Check(ctx)
}
