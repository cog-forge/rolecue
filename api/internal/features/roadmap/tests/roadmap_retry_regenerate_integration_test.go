//go:build integration

package tests

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"

	questionbankrepository "github.com/cog-forge/rolecue/api/internal/features/questionbank/repository"
	questionbankservice "github.com/cog-forge/rolecue/api/internal/features/questionbank/service"
	"github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	roadmapservice "github.com/cog-forge/rolecue/api/internal/features/roadmap/service"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
)

// generation builds the Roadmap generation service of a Confirm environment, for Retry.
func (c confirmEnv) generation(t *testing.T, topics *topicsFixture, retries int) *roadmapservice.Service {
	t.Helper()
	bankRepo := questionbankrepository.NewRepository(c.pool)
	bank, err := questionbankservice.New(bankRepo, c.bank, 0, 5)
	if err != nil {
		t.Fatal(err)
	}
	generation, err := roadmapservice.New(c.roadmaps, topics, bankRepo, bank, bankRepo, retries)
	if err != nil {
		t.Fatal(err)
	}
	return generation
}

// legacyConfirmed leaves the profile confirmed with its Roadmap still pending: a profile confirmed before the
// Roadmap existed.
func (c confirmEnv) legacyConfirmed(t *testing.T, profile uuid.UUID) {
	t.Helper()
	c.exec(t, `UPDATE role_profiles SET status='confirmed' WHERE id=$1`, profile)
}

func (c confirmEnv) itemIDs(t *testing.T, owner, profile uuid.UUID) []uuid.UUID {
	t.Helper()
	items, err := c.roadmaps.ListItems(c.ctx, owner, profile)
	if err != nil {
		t.Fatal(err)
	}
	ids := make([]uuid.UUID, len(items))
	for i, item := range items {
		ids[i] = item.ID
	}
	return ids
}

func TestConcurrentRetriesRunOneGeneration(t *testing.T) {
	topics := &topicsFixture{replies: []domain.TopicCandidate{goodTopics()}, delay: 300 * time.Millisecond}
	c := newConfirmEnv(t, topics, 1)
	owner := c.user(t, "candidate")
	profile := c.reviewed(t, owner)
	c.legacyConfirmed(t, profile.ID)
	generation := c.generation(t, topics, 1)

	var ok, conflict atomic.Int32
	var wg sync.WaitGroup
	for range 6 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			roadmap, err := generation.Retry(c.ctx, owner, "candidate", profile.ID)
			switch {
			case err == nil && roadmap.GenerationStatus == domain.StatusReady:
				ok.Add(1)
			case apperror.IsCode(err, apperror.CodeRoadmapGenerating):
				conflict.Add(1)
			default:
				t.Errorf("retry = %+v, %v", roadmap, err)
			}
		}()
	}
	wg.Wait()
	if topics.calls.Load() != 1 || c.bank.calls.Load() != 1 {
		t.Fatalf("model calls topics=%d bank=%d, want one generation for six concurrent retries", topics.calls.Load(), c.bank.calls.Load())
	}
	if ok.Load() < 1 || ok.Load()+conflict.Load() != 6 {
		t.Fatalf("ok=%d conflict=%d", ok.Load(), conflict.Load())
	}
	// A late retry of the finished roadmap is a no-op, not a second generation and not an error.
	if roadmap, err := generation.Retry(c.ctx, owner, "candidate", profile.ID); err != nil || roadmap.GenerationStatus != domain.StatusReady || topics.calls.Load() != 1 {
		t.Fatalf("late retry = %+v, %v, topic calls %d", roadmap, err, topics.calls.Load())
	}
	if n := c.count(t, `SELECT count(*) FROM roadmap_items WHERE roadmap_id=$1`, c.roadmap(t, owner, profile.ID).ID); n != 4 {
		t.Fatalf("topics = %d, want 4", n)
	}
}

func TestRetryNeverResetsAReadyRoadmapWithSessions(t *testing.T) {
	topics := &topicsFixture{replies: []domain.TopicCandidate{goodTopics()}}
	c := newConfirmEnv(t, topics, 1)
	owner := c.user(t, "candidate")
	profile := c.reviewed(t, owner)
	if _, err := c.app.Confirm(c.ctx, owner, "candidate", profile.ID); err != nil {
		t.Fatal(err)
	}
	before := c.itemIDs(t, owner, profile.ID)
	var question uuid.UUID
	if err := c.pool.QueryRow(c.ctx, `SELECT id FROM core_questions WHERE jd_id=$1 LIMIT 1`, profile.JDID).Scan(&question); err != nil {
		t.Fatal(err)
	}
	c.interview(t, profile.ID, question, uuid.Nil)

	generation := c.generation(t, topics, 1)
	roadmap, err := generation.Retry(c.ctx, owner, "candidate", profile.ID)
	if err != nil || roadmap.GenerationStatus != domain.StatusReady {
		t.Fatalf("retry = %+v, %v", roadmap, err)
	}
	after := c.itemIDs(t, owner, profile.ID)
	if len(after) != len(before) || after[0] != before[0] || topics.calls.Load() != 1 {
		t.Fatal("a retry reset a ready roadmap that already has sessions")
	}
}

func TestRetryOfALegacyProfileWithSessionsIsNotRetryable(t *testing.T) {
	topics := &topicsFixture{replies: []domain.TopicCandidate{goodTopics()}}
	c := newConfirmEnv(t, topics, 1)
	owner := c.user(t, "candidate")
	profile := c.reviewed(t, owner)
	c.legacyConfirmed(t, profile.ID)
	c.exec(t, `INSERT INTO core_questions(jd_id,content) VALUES($1,'Old question?')`, profile.JDID)
	var question uuid.UUID
	if err := c.pool.QueryRow(c.ctx, `SELECT id FROM core_questions WHERE jd_id=$1`, profile.JDID).Scan(&question); err != nil {
		t.Fatal(err)
	}
	c.interview(t, profile.ID, question, uuid.Nil)
	if _, err := c.generation(t, topics, 1).Retry(c.ctx, owner, "candidate", profile.ID); !apperror.IsCode(err, apperror.CodeRoadmapNotRetryable) {
		t.Fatalf("retry = %v, want ROADMAP_NOT_RETRYABLE", err)
	}
	if topics.calls.Load() != 0 {
		t.Fatal("a refused retry called the model")
	}
}
