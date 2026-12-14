package service

import (
	"context"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/extract"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/google/uuid"
)

type fakeIngestRepo struct {
	claimed []Claimed
	saved   map[uuid.UUID][]PassageVector
	model   map[uuid.UUID]string
	failed  map[uuid.UUID]string
	now     time.Time
	stale   time.Time
}

func (r *fakeIngestRepo) ClaimDocuments(_ context.Context, now, staleBefore time.Time, limit int) ([]Claimed, error) {
	r.now, r.stale = now, staleBefore
	out := r.claimed
	if len(out) > limit {
		out = out[:limit]
	}
	r.claimed = nil
	return out, nil
}
func (r *fakeIngestRepo) SavePassages(_ context.Context, id uuid.UUID, model string, passages []PassageVector) error {
	r.saved[id], r.model[id] = passages, model
	return nil
}
func (r *fakeIngestRepo) FailDocument(_ context.Context, id uuid.UUID, reason string) error {
	r.failed[id] = reason
	return nil
}

type objectStore struct {
	fakeStore
	objects map[string]string
}

func (s *objectStore) Download(_ context.Context, key string) (storage.Object, error) {
	body, ok := s.objects[key]
	if !ok {
		return storage.Object{}, errors.New("no such object")
	}
	return storage.Object{Body: io.NopCloser(strings.NewReader(body)), Size: int64(len(body))}, nil
}

type fakeEmbedder struct {
	calls int
	err   error
}

func (e *fakeEmbedder) Model() string { return "fake-model" }
func (e *fakeEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	e.calls++
	if e.err != nil {
		return nil, e.err
	}
	out := make([][]float32, len(texts))
	for i := range out {
		out[i] = make([]float32, 1536)
	}
	return out, nil
}

func newIngestTest(objects map[string]string, claimed ...Claimed) (*Service, *fakeIngestRepo, *fakeEmbedder) {
	repo := &fakeIngestRepo{claimed: claimed, saved: map[uuid.UUID][]PassageVector{}, model: map[uuid.UUID]string{}, failed: map[uuid.UUID]string{}}
	store := &objectStore{objects: objects}
	emb := &fakeEmbedder{}
	s := NewService(&fakeRepo{}, store)
	s.SetIngestion(repo, store, extract.New(), emb)
	return s, repo, emb
}

func TestIngest_MarkdownBecomesReview(t *testing.T) {
	id := uuid.New()
	s, repo, _ := newIngestTest(map[string]string{"k": "# Remote work\n\nStaff may work from home two days a week."},
		Claimed{ID: id, Title: "Handbook", MimeType: domain.MimeMarkdown, ObjectKey: "k"})
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, time.UTC)
	n, err := s.Ingest(context.Background(), now)
	if err != nil || n != 1 {
		t.Fatalf("n %d, err %v", n, err)
	}
	got := repo.saved[id]
	if len(got) != 1 || got[0].SectionTitle != "Remote work" || len(got[0].Embedding) != 1536 || repo.model[id] != "fake-model" {
		t.Fatalf("saved %+v, model %q", got, repo.model[id])
	}
	if !repo.now.Equal(now) || !repo.stale.Equal(now.Add(-10*time.Minute)) {
		t.Fatalf("claim now %v stale %v", repo.now, repo.stale)
	}
}

func TestIngest_RefusedFileFailsWithItsReason(t *testing.T) {
	id := uuid.New()
	s, repo, emb := newIngestTest(map[string]string{"k": "   "}, Claimed{ID: id, Title: "T", MimeType: domain.MimeText, ObjectKey: "k"})
	if _, err := s.Ingest(context.Background(), time.Now()); err != nil {
		t.Fatal(err)
	}
	if repo.failed[id] != domain.ReasonEmpty || emb.calls != 0 {
		t.Fatalf("failed %q, embed calls %d", repo.failed[id], emb.calls)
	}
}

func TestIngest_EmbedderErrorFailsAsProvider(t *testing.T) {
	id := uuid.New()
	s, repo, emb := newIngestTest(map[string]string{"k": "Some text."}, Claimed{ID: id, Title: "T", MimeType: domain.MimeText, ObjectKey: "k"})
	emb.err = errors.New("429")
	if _, err := s.Ingest(context.Background(), time.Now()); err != nil {
		t.Fatal(err)
	}
	if repo.failed[id] != domain.ReasonProvider || len(repo.saved) != 0 {
		t.Fatalf("failed %q, saved %d", repo.failed[id], len(repo.saved))
	}
}

func TestIngest_MissingObjectFailsAsProvider(t *testing.T) {
	id := uuid.New()
	s, repo, _ := newIngestTest(map[string]string{}, Claimed{ID: id, Title: "T", MimeType: domain.MimeText, ObjectKey: "gone"})
	if _, err := s.Ingest(context.Background(), time.Now()); err != nil {
		t.Fatal(err)
	}
	if repo.failed[id] != domain.ReasonProvider {
		t.Fatalf("failed %q", repo.failed[id])
	}
}

func TestIngest_WithoutIngestionConfiguredDoesNothing(t *testing.T) {
	s := NewService(&fakeRepo{}, &fakeStore{})
	if n, err := s.Ingest(context.Background(), time.Now()); n != 0 || err != nil {
		t.Fatalf("n %d, err %v", n, err)
	}
}
