//go:build integration

package tests

import (
	"context"
	"errors"
	"io"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/knowledge/domain"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/extract"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/google/uuid"
)

// memStore serves the uploaded documents from memory.
type memStore struct {
	mu      sync.Mutex
	objects map[string]string
}

func (s *memStore) Upload(_ context.Context, body io.ReadSeeker, _ string) (string, error) {
	data, _ := io.ReadAll(body)
	key := "k-" + uuid.NewString()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.objects[key] = string(data)
	return key, nil
}
func (s *memStore) Delete(context.Context, string) error { return nil }
func (s *memStore) Download(_ context.Context, key string) (storage.Object, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	body, ok := s.objects[key]
	if !ok {
		return storage.Object{}, errors.New("missing")
	}
	return storage.Object{Body: io.NopCloser(strings.NewReader(body))}, nil
}

// countingEmbedder returns a vector per text and counts the texts it embedded.
type countingEmbedder struct {
	mu    sync.Mutex
	texts int
}

func (e *countingEmbedder) Model() string { return "test-embedding" }
func (e *countingEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	e.mu.Lock()
	e.texts += len(texts)
	e.mu.Unlock()
	out := make([][]float32, len(texts))
	for i := range out {
		v := make([]float32, 1536)
		v[i%1536] = 1
		out[i] = v
	}
	return out, nil
}

func (e *env) ingestService() (*service.Service, *memStore, *countingEmbedder) {
	store, emb := &memStore{objects: map[string]string{}}, &countingEmbedder{}
	s := service.NewService(e.repo(), store)
	s.SetIngestion(e.repo(), store, extract.New(), emb)
	return s, store, emb
}

func TestIngest_ConcurrentRunsProcessEachDocumentOnce(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	s, _, emb := e.ingestService()
	var ids []uuid.UUID
	for i := 0; i < 3; i++ {
		d, err := s.Upload(e.ctx, r, "recruiter", service.Upload{Title: "Doc", FileName: "doc.md", MimeType: domain.MimeMarkdown,
			Data: []byte("# Remote work\n\nStaff may work from home two days a week.")})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, d.ID)
	}
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.Ingest(e.ctx, time.Now()); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	// Other lanes' documents never exist in this database, but run once more to drain anything left over.
	if _, err := s.Ingest(e.ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	for _, id := range ids {
		d, err := e.repo().GetDocument(e.ctx, r, id)
		if err != nil || d.Status != domain.StatusReview || d.PassageCount != 1 {
			t.Fatalf("document %s: %+v, %v", id, d, err)
		}
	}
	if emb.texts != 3 {
		t.Fatalf("embedded %d texts, want one per document", emb.texts)
	}
}

func TestIngest_StaleClaimIsTakenAgain(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	s, _, _ := e.ingestService()
	d, err := s.Upload(e.ctx, r, "recruiter", service.Upload{FileName: "doc.md", MimeType: domain.MimeMarkdown, Data: []byte("Team text.")})
	if err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE public.recruiter_documents SET processing_started_at = now() - interval '5 minutes' WHERE id = $1`, d.ID)
	if _, err := s.Ingest(e.ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	if got, _ := e.repo().GetDocument(e.ctx, r, d.ID); got.Status != domain.StatusProcessing {
		t.Fatalf("a claim 5 minutes old was taken again: %s", got.Status)
	}
	e.exec(`UPDATE public.recruiter_documents SET processing_started_at = now() - interval '11 minutes' WHERE id = $1`, d.ID)
	if _, err := s.Ingest(e.ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	if got, _ := e.repo().GetDocument(e.ctx, r, d.ID); got.Status != domain.StatusReview {
		t.Fatalf("a claim 11 minutes old was not taken again: %s", got.Status)
	}
}

func TestIngest_ScanFailsWithReason(t *testing.T) {
	e := newEnv(t)
	r := e.user("recruiter")
	s, _, _ := e.ingestService()
	d, err := s.Upload(e.ctx, r, "recruiter", service.Upload{FileName: "empty.txt", MimeType: domain.MimeText, Data: []byte(" \n ")})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Ingest(e.ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	if got, _ := e.repo().GetDocument(e.ctx, r, d.ID); got.Status != domain.StatusFailed || got.FailureReason != domain.ReasonEmpty {
		t.Fatalf("%+v", got)
	}
}
