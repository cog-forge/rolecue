package service

import (
	"fmt"
	"slices"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
)

func TestPlanTopUp(t *testing.T) {
	req := func(name, kind string) domain.ConfirmedRequirement {
		return domain.ConfirmedRequirement{Name: name, Type: kind}
	}
	requirements := []domain.ConfirmedRequirement{
		req("API versioning", "required"),
		req("Kubernetes", "preferred"),
		req("Docker Compose", "required"),
		req("Flyway", "required"),
	}
	existing := []string{
		"How do you version a REST API?",
		"How do you run a service and its database with Docker Compose?",
		"What does Docker Compose add over plain containers?",
	}

	focus, related := planTopUp(requirements, existing, 3)
	// Uncovered first (required before preferred), then the least covered.
	if want := []string{"Flyway", "Kubernetes", "API versioning"}; !slices.Equal(focus, want) {
		t.Fatalf("focus = %v, want %v", focus, want)
	}
	if want := existing[:1]; !slices.Equal(related, want) {
		t.Fatalf("related = %v, want %v", related, want)
	}
}

func TestPlanTopUpCapsRelatedQuestions(t *testing.T) {
	existing := make([]string, 0, maxRelatedExisting+5)
	for i := range maxRelatedExisting + 5 {
		existing = append(existing, fmt.Sprintf("Docker question %d", i))
	}
	_, related := planTopUp([]domain.ConfirmedRequirement{{Name: "Docker"}}, existing, 10)
	if len(related) != maxRelatedExisting || related[len(related)-1] != existing[len(existing)-1] {
		t.Fatalf("related keeps the newest %d, got %d ending %q", maxRelatedExisting, len(related), related[len(related)-1])
	}
}
