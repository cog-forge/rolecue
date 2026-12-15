package service

import (
	"context"
	"strings"
	"testing"
)

func TestPopplerCommandDoesNotInheritSecrets(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://rolecue:secret@db/rolecue")
	t.Setenv("LLM_API_KEY", "sk-secret")
	t.Setenv("PAYOS_CHECKSUM_KEY", "checksum-secret")

	cmd := popplerCommand(context.Background(), "pdftotext", "-enc", "UTF-8", "in.pdf", "-")
	if cmd.Env == nil {
		t.Fatal("poppler command left cmd.Env nil, which inherits the full process environment")
	}
	for _, entry := range cmd.Env {
		key, _, _ := strings.Cut(entry, "=")
		if key == "DATABASE_URL" || key == "LLM_API_KEY" || key == "PAYOS_CHECKSUM_KEY" {
			t.Fatalf("secret %q leaked into poppler command env", key)
		}
	}
}
