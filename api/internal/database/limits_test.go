package database

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/testsupport/fakepg"
)

// The API pool must ask the server to enforce its limits, and ask for none when they are zero.
func TestPoolSessionsCarryTheTimeouts(t *testing.T) {
	names := []string{"statement_timeout", "lock_timeout", "idle_in_transaction_session_timeout"}
	for _, tc := range []struct {
		name string
		cfg  config.DatabaseConfig
		want []string
	}{
		{"set", config.DatabaseConfig{StatementTimeout: 30 * time.Second, LockTimeout: 5 * time.Second, IdleInTransactionTimeout: time.Minute}, []string{"30000", "5000", "60000"}},
		{"off", config.DatabaseConfig{}, []string{"", "", ""}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := fakepg.Start(t)
			tc.cfg.URL = server.DSN()
			pool, err := NewDatabasePool(&tc.cfg)
			if err != nil {
				t.Fatal(err)
			}
			defer pool.Close()
			params := server.Startups()[0]
			for i, name := range names {
				if params[name] != tc.want[i] {
					t.Errorf("%s = %q, want %q", name, params[name], tc.want[i])
				}
			}
		})
	}
}
