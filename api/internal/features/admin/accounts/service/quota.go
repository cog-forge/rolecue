package service

import (
	"context"

	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// QuotaEvents sends only a status update. Reasons and review notes stay in the authenticated UI.
func QuotaEvents(pool *pgxpool.Pool, c cache.Store, mail *email.Dispatcher) func(context.Context, uuid.UUID, string) {
	tpl, err := email.NewTemplate("quota", "RoleCue quota request {{.Status}}", "{{.Message}}")
	if err != nil {
		panic(err)
	}
	return func(ctx context.Context, user uuid.UUID, status string) {
		if status == "approved" && c != nil {
			c.Bump(cache.NSJobPostingOwner(user))
		}
		if mail == nil {
			return
		}
		rows, e := pool.Query(ctx, `SELECT email FROM users WHERE email_verified AND NOT coalesce(is_locked,false)
AND CASE WHEN $1::boolean THEN role='admin' ELSE id=$2 END`, status == "pending", user)
		if e != nil {
			return
		}
		defer rows.Close()
		message := "Your quota request was " + status + ". Open your profile to see the details."
		if status == "pending" {
			message = "A quota request is awaiting review. Open Quota requests in Accounts to review it."
		}
		for rows.Next() {
			var to string
			if rows.Scan(&to) != nil {
				return
			}
			msg, e := tpl.Render(to, struct{ Status, Message string }{status, message})
			if e == nil {
				mail.Dispatch("quota_request", msg)
			}
		}
	}
}
