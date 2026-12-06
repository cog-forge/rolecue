//go:build integration

package tests

import (
	"sync"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/stretchr/testify/require"
)

type safeMailRecorder struct {
	mu       sync.Mutex
	messages []email.Message
}

func (r *safeMailRecorder) Dispatch(_ string, m email.Message) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.messages = append(r.messages, m)
}

// Webhooks and syncs race for the same top-up. Whichever call settles it sends the receipt; the others find it
// settled and send nothing, so the owner gets exactly one mail.
func TestDepositReceiptIsSentOnceWhenWebhooksAndSyncsRace(t *testing.T) {
	e := newTopUpEnv(t)
	user, pkg := e.newUser(t), e.newPackage(t, 50000, 100)
	rec := &safeMailRecorder{}
	require.NoError(t, e.svc.SetNotices(rec, "https://rolecue.test", service.NoticeTemplates{Succeeded: "tpl-succeeded", Failed: "tpl-failed", Cancelled: "tpl-cancelled"}))
	order := e.checkoutPaid(t, user, pkg, 50000)

	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if i%2 == 0 {
				_ = e.webhook(order)
			} else {
				_, _ = e.svc.SyncDepositStatus(e.ctx, user, order)
			}
		}()
	}
	wg.Wait()

	require.Equal(t, "success", e.status(t, order))
	rec.mu.Lock()
	defer rec.mu.Unlock()
	require.Len(t, rec.messages, 1, "one receipt for one settlement")
	m := rec.messages[0]
	require.Equal(t, user.String()+"@example.com", m.To)
	require.Equal(t, "tpl-succeeded", m.Template.ID)
	require.Equal(t, "Top Up", m.Template.Variables["USER_NAME"])
	require.Equal(t, "100", m.Template.Variables["COIN_AMOUNT"])
	require.Equal(t, "https://rolecue.test/billing", m.Template.Variables["WALLET_URL"])
}
