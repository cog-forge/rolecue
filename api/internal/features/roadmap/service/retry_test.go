package service

import (
	"context"
	"testing"

	"github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/cog-forge/rolecue/api/internal/features/roadmap/repository"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

func (h *harness) retry(role string) (domain.Roadmap, error) {
	return h.svc.Retry(context.Background(), uuid.New(), role, uuid.New())
}

func (h *harness) noModelCalls(t *testing.T) {
	t.Helper()
	if h.topics.calls+h.bank.calls+h.store.claims != 0 {
		t.Fatalf("topics=%d bank=%d claims=%d, want no model call and no claim", h.topics.calls, h.bank.calls, h.store.claims)
	}
}

func TestRetryIsForCandidatesOnly(t *testing.T) {
	h := newHarness(t, domain.StatusFailed, 1, confirmed(), valid())
	if _, err := h.retry("recruiter"); !apperror.IsCode(err, apperror.CodeForbidden) {
		t.Fatalf("retry by a recruiter: %v, want FORBIDDEN", err)
	}
	h.noModelCalls(t)
}

func TestRetryHidesAForeignProfile(t *testing.T) {
	h := newHarness(t, domain.StatusFailed, 1, confirmed(), valid())
	h.store.stateErr = apperror.New(apperror.CodeJDNotFound, "Role Profile not found.")
	if _, err := h.retry("candidate"); !apperror.IsCode(err, apperror.CodeJDNotFound) {
		t.Fatalf("retry: %v, want JD_NOT_FOUND", err)
	}
	h.noModelCalls(t)
}

func TestRetryNeedsConfirmedRequirements(t *testing.T) {
	h := newHarness(t, domain.StatusPending, 1, confirmed(), valid())
	h.store.state.Confirmed = false
	if _, err := h.retry("candidate"); !apperror.IsCode(err, apperror.CodeRequirementsNotConfirmed) {
		t.Fatalf("retry: %v, want REQUIREMENTS_NOT_CONFIRMED", err)
	}
	h.noModelCalls(t)
}

func TestRetryOfAFailedRoadmapGeneratesAndReturnsIt(t *testing.T) {
	h := newHarness(t, domain.StatusFailed, 1, confirmed(), valid())
	roadmap, err := h.retry("candidate")
	if err != nil || roadmap.ID != h.store.roadmap.ID {
		t.Fatalf("roadmap=%+v err=%v", roadmap, err)
	}
	if h.topics.calls != 1 || h.bank.calls != 1 || len(h.store.published) != 1 {
		t.Fatalf("topics=%d bank=%d published=%d, want one generation", h.topics.calls, h.bank.calls, len(h.store.published))
	}
	if len(h.store.allowedFrom) != 2 || h.store.allowedFrom[0] != domain.StatusPending || h.store.allowedFrom[1] != domain.StatusFailed {
		t.Fatalf("retry claims from %v, want pending and failed only", h.store.allowedFrom)
	}
}

func TestRetryOfAReadyRoadmapIsAnIdempotentNoOp(t *testing.T) {
	h := newHarness(t, domain.StatusReady, 1, confirmed(), valid())
	h.store.state.HasSessions = true
	roadmap, err := h.retry("candidate")
	if err != nil || roadmap.GenerationStatus != domain.StatusReady {
		t.Fatalf("roadmap=%+v err=%v, want the ready roadmap back untouched", roadmap, err)
	}
	h.noModelCalls(t)
}

func TestRetryOfAGeneratingRoadmapIsAConflict(t *testing.T) {
	h := newHarness(t, domain.StatusGenerating, 1, confirmed(), valid())
	h.store.claimErr = repository.ErrNotClaimable
	if _, err := h.retry("candidate"); !apperror.IsCode(err, apperror.CodeRoadmapGenerating) {
		t.Fatalf("retry: %v, want ROADMAP_GENERATING", err)
	}
	if h.topics.calls+h.bank.calls != 0 {
		t.Fatal("a conflict must not call a model")
	}
}

func TestRetryOfAProfileWithSessionsIsRefusedBeforeAnyModelCall(t *testing.T) {
	h := newHarness(t, domain.StatusPending, 1, confirmed(), valid())
	h.store.state.HasSessions = true
	if _, err := h.retry("candidate"); !apperror.IsCode(err, apperror.CodeRoadmapNotRetryable) {
		t.Fatalf("retry: %v, want ROADMAP_NOT_RETRYABLE", err)
	}
	h.noModelCalls(t)
}
