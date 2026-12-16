package subproc

import (
	"strings"
	"testing"
)

func TestMinimalEnvExcludesSecretsAndKeepsEssentials(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user:secret@db/rolecue")
	t.Setenv("LLM_API_KEY", "sk-test-secret")
	t.Setenv("PAYOS_API_KEY", "payos-secret")
	t.Setenv("ADMIN_AUTH_INTERNAL_SECRET", "admin-secret")
	t.Setenv("PATH", "/usr/bin:/bin")

	env := MinimalEnv("LC_ALL=C")

	var hasPath, hasLCAll bool
	for _, entry := range env {
		key, _, _ := strings.Cut(entry, "=")
		switch key {
		case "DATABASE_URL", "LLM_API_KEY", "PAYOS_API_KEY", "ADMIN_AUTH_INTERNAL_SECRET":
			t.Fatalf("secret env var %q leaked into subprocess environment", key)
		case "PATH":
			hasPath = entry == "PATH=/usr/bin:/bin"
		case "LC_ALL":
			hasLCAll = entry == "LC_ALL=C"
		}
	}
	if !hasPath {
		t.Fatalf("expected PATH in minimal env, got %v", env)
	}
	if !hasLCAll {
		t.Fatalf("expected LC_ALL=C in minimal env, got %v", env)
	}
}
