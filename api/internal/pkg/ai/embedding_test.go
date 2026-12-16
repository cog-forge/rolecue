package ai

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

// embeddingServer answers like Azure OpenAI v1 embeddings. Each vector has dims entries and its first entry is
// the input's position in the request, so the test can check the order.
type embeddingServer struct {
	mu       sync.Mutex
	paths    []string
	keys     []string
	batches  []int
	dims     int
	status   int
	body     string
	promptTk int
}

func (s *embeddingServer) handler(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	s.paths = append(s.paths, r.URL.Path)
	s.keys = append(s.keys, r.Header.Get("api-key"))
	s.mu.Unlock()
	if s.status != 0 {
		w.WriteHeader(s.status)
		_, _ = w.Write([]byte(s.body))
		return
	}
	var req struct {
		Model      string   `json:"model"`
		Input      []string `json:"input"`
		Dimensions int      `json:"dimensions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Model != "text-embedding-3-small" || req.Dimensions != 1536 {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	s.mu.Lock()
	s.batches = append(s.batches, len(req.Input))
	s.mu.Unlock()
	data := make([]map[string]any, len(req.Input))
	for i, text := range req.Input {
		v := make([]float32, s.dims)
		_, _ = fmt.Sscanf(text, "text %f", &v[0])
		data[i] = map[string]any{"index": i, "embedding": v}
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"data": data, "model": req.Model, "usage": map[string]int{"prompt_tokens": s.promptTk, "total_tokens": s.promptTk}})
}

func newEmbeddingTest(t *testing.T, s *embeddingServer) (*AzureEmbedder, *httptest.Server) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(s.handler))
	t.Cleanup(srv.Close)
	e, err := NewAzureEmbedder(config.AIConfig{
		AzureFoundryEndpoint: srv.URL + "/api/projects/p/openai/v1/responses",
		AzureFoundryAPIKey:   "secret-key-123",
		Embedding:            config.EmbeddingConfig{Model: "text-embedding-3-small", BatchSize: 64, Timeout: 5 * time.Second},
	}, srv.Client())
	if err != nil {
		t.Fatal(err)
	}
	return e, srv
}

func texts(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("text %d", i)
	}
	return out
}

func TestAzureEmbedder_UsesResourceHost(t *testing.T) {
	s := &embeddingServer{dims: 1536}
	e, _ := newEmbeddingTest(t, s)
	if _, err := e.Embed(recording(&usageStore{}), texts(1)); err != nil {
		t.Fatal(err)
	}
	if len(s.paths) != 1 || s.paths[0] != "/openai/v1/embeddings" || s.keys[0] != "secret-key-123" {
		t.Fatalf("paths %v keys %v", s.paths, s.keys)
	}
}

func TestAzureEmbedder_Batches(t *testing.T) {
	s := &embeddingServer{dims: 1536}
	e, _ := newEmbeddingTest(t, s)
	got, err := e.Embed(recording(&usageStore{}), texts(130))
	if err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(s.batches) != "[64 64 2]" {
		t.Fatalf("batches %v", s.batches)
	}
	if len(got) != 130 {
		t.Fatalf("vectors %d", len(got))
	}
	for i, v := range got {
		if len(v) != 1536 || v[0] != float32(i) {
			t.Fatalf("vector %d: len %d first %v", i, len(v), v[0])
		}
	}
}

func TestAzureEmbedder_RejectsWrongDimension(t *testing.T) {
	s := &embeddingServer{dims: 3}
	e, _ := newEmbeddingTest(t, s)
	if _, err := e.Embed(recording(&usageStore{}), texts(2)); err == nil {
		t.Fatal("3-dimension vectors were accepted")
	}
}

func TestAzureEmbedder_RecordsUsage(t *testing.T) {
	s := &embeddingServer{dims: 1536, promptTk: 42}
	e, _ := newEmbeddingTest(t, s)
	store := &usageStore{}
	if _, err := e.Embed(recording(store), texts(3)); err != nil {
		t.Fatal(err)
	}
	if len(store.finished) != 1 {
		t.Fatalf("finished %d", len(store.finished))
	}
	got := store.finished[0]
	if got.Call.Task != "embedding" || got.Call.Provider != "azure_foundry" || got.Call.Model != "text-embedding-3-small" ||
		got.Status != aiusage.StatusSucceeded || quantities(got)[aiusage.InputTokens] != 42 {
		t.Fatalf("%+v", got)
	}
}

func TestAzureEmbedder_KeyNeverInError(t *testing.T) {
	s := &embeddingServer{status: http.StatusUnauthorized, body: `{"error":"bad key secret-key-123"}`}
	e, _ := newEmbeddingTest(t, s)
	_, err := e.Embed(recording(&usageStore{}), texts(1))
	if err == nil || strings.Contains(err.Error(), "secret-key-123") {
		t.Fatalf("err = %v", err)
	}
}

func TestAzureEmbedder_EmptyInputMakesNoCall(t *testing.T) {
	s := &embeddingServer{dims: 1536}
	e, _ := newEmbeddingTest(t, s)
	got, err := e.Embed(recording(&usageStore{}), nil)
	if err != nil || len(got) != 0 || len(s.paths) != 0 {
		t.Fatalf("got %d, err %v, calls %d", len(got), err, len(s.paths))
	}
}

// A redirect would carry the api-key header to another host, so the embedder never follows one (AIE-16).
func TestAzureEmbedder_DoesNotFollowRedirects(t *testing.T) {
	var otherHits atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		otherHits.Add(1)
	}))
	t.Cleanup(other.Close)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL+"/steal", http.StatusTemporaryRedirect)
	}))
	t.Cleanup(srv.Close)
	e, err := NewAzureEmbedder(config.AIConfig{
		AzureFoundryEndpoint: srv.URL + "/api/projects/p/openai/v1/responses",
		AzureFoundryAPIKey:   "secret-key-123",
		Embedding:            config.EmbeddingConfig{Model: "text-embedding-3-small", BatchSize: 64, Timeout: 5 * time.Second},
	}, &http.Client{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.Embed(recording(&usageStore{}), texts(1)); err == nil {
		t.Fatal("a redirect answer must fail the call")
	}
	if otherHits.Load() != 0 {
		t.Fatal("the embedder followed a redirect to another host")
	}
}
