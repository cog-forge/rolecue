//go:build integration

package tests

import (
	"sync"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/domain"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/payos"
	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/stretchr/testify/require"
)

// An order closed here before the money arrived is credited by the owner's sync, once, however often it repeats.
func TestSyncRecoversALatePaymentOnce(t *testing.T) {
	for _, closed := range []payos.PaymentLinkStatus{payos.PaymentLinkStatusCancelled, payos.PaymentLinkStatusExpired} {
		t.Run(string(closed), func(t *testing.T) {
			e := newTopUpEnv(t)
			user, pkg := e.newUser(t), e.newPackage(t, 50000, 100)
			rec := &safeMailRecorder{}
			require.NoError(t, e.svc.SetNotices(rec, "https://rolecue.test", service.NoticeTemplates{Succeeded: "tpl-succeeded", Failed: "tpl-failed", Cancelled: "tpl-cancelled"}))
			order := e.checkoutPaid(t, user, pkg, 50000)
			e.payos.settle(order, closed, 0)
			require.NoError(t, e.webhook(order))
			closedAs := e.status(t, order)
			require.NotEqual(t, "pending", closedAs)
			require.Len(t, rec.messages, 1)

			// Not paid: the sync leaves the order as it is and tells nobody again.
			tx, err := e.svc.SyncDepositStatus(e.ctx, user, order)
			require.NoError(t, err)
			require.EqualValues(t, closedAs, tx.Status)
			require.Len(t, rec.messages, 1)

			e.payos.settle(order, payos.PaymentLinkStatusPaid, 50000)
			for range 3 {
				tx, err := e.svc.SyncDepositStatus(e.ctx, user, order)
				require.NoError(t, err)
				require.Equal(t, domain.StatusSuccess, tx.Status)
			}
			require.NoError(t, e.webhook(order))
			balance, _ := e.balance(t, user)
			require.EqualValues(t, 100, balance)
			require.Equal(t, 1, e.rowCount(t, user))
			require.Len(t, rec.messages, 2, "one receipt for the recovered payment")
		})
	}
}

func TestLatePaymentSyncRacingWebhookCreditsOnce(t *testing.T) {
	e := newTopUpEnv(t)
	user, pkg := e.newUser(t), e.newPackage(t, 50000, 100)
	order := e.checkoutPaid(t, user, pkg, 50000)
	e.payos.settle(order, payos.PaymentLinkStatusCancelled, 0)
	require.NoError(t, e.webhook(order))
	e.payos.settle(order, payos.PaymentLinkStatusPaid, 50000)

	start := make(chan struct{})
	errs := make([]error, 16)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			if i%2 == 0 {
				errs[i] = e.webhook(order)
				return
			}
			_, errs[i] = e.svc.SyncDepositStatus(e.ctx, user, order)
		}()
	}
	close(start)
	wg.Wait()
	for _, err := range errs {
		require.NoError(t, err)
	}
	balance, _ := e.balance(t, user)
	require.EqualValues(t, 100, balance)
	require.Equal(t, "success", e.status(t, order))
}
