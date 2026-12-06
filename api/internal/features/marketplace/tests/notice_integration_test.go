//go:build integration

package tests

import (
	"fmt"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/marketplace/repository"
)

func TestUserEmailReadsTheAddressOfTheAccount(t *testing.T) {
	w := newWorld(t)
	id := w.user("candidate")

	got, err := repository.NewRepository(w.pool).UserEmail(w.ctx, id)

	if want := fmt.Sprintf("mp-%s@example.test", id); err != nil || got != want {
		t.Fatalf("UserEmail() = %q, %v; want %q", got, err, want)
	}
}

func TestUserEmailOfAMissingAccountIsAnError(t *testing.T) {
	w := newWorld(t)
	var missing [16]byte // the zero UUID owns no account

	if got, err := repository.NewRepository(w.pool).UserEmail(w.ctx, missing); err == nil || got != "" {
		t.Fatalf("UserEmail(missing) = %q, %v; want an error and no address", got, err)
	}
}
