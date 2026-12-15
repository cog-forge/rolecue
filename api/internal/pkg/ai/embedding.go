package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
)

// TaskEmbedding labels embedding calls in the usage ledger.
const TaskEmbedding = "embedding"

// Embedder turns texts into vectors of config.EmbeddingDimensions, in input order.
type Embedder interface {
	Embed(ctx context.Context, texts []string) ([][]float32, error)
	// Model is the deployment the vectors come from; it is stored with every passage.
	Model() string
}

// AzureEmbedder calls an Azure Foundry embedding deployment. The configured AZURE_FOUNDRY_ENDPOINT is the project
// URL the chat routes use (…/api/projects/<p>/openai/v1/responses); embeddings answer 404 there, so only its
// scheme and host are kept and the request goes to <host>/openai/v1/embeddings (checked live on 2026-12-13).
type AzureEmbedder struct {
	url     string
	key     string
	model   string
	batch   int
	timeout time.Duration
	client  *http.Client
}

var _ Embedder = (*AzureEmbedder)(nil)

// maxEmbeddingResponseBytes bounds one response: 2048 vectors of 1536 floats as JSON stay well under it.
const maxEmbeddingResponseBytes = 128 << 20

// NewAzureEmbedder builds the embedder from the AI configuration. A nil client uses http.DefaultClient.
func NewAzureEmbedder(cfg config.AIConfig, client *http.Client) (*AzureEmbedder, error) {
	e := cfg.Embedding.Resolved()
	if e.Model == "" {
		return nil, errors.New("embedding model is not configured")
	}
	u, err := url.Parse(strings.TrimSpace(cfg.AzureFoundryEndpoint))
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return nil, errors.New("AZURE_FOUNDRY_ENDPOINT is not a URL")
	}
	key := strings.TrimSpace(cfg.AzureFoundryAPIKey)
	if key == "" {
		return nil, errors.New("AZURE_FOUNDRY_API_KEY is not set")
	}
	if client == nil {
		client = &http.Client{}
	}
	// The api-key header would follow a redirect to another host, so a redirect is never followed.
	if client.CheckRedirect == nil {
		safe := *client
		safe.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		client = &safe
	}
	return &AzureEmbedder{
		url: u.Scheme + "://" + u.Host + "/openai/v1/embeddings", key: key, model: e.Model,
		batch: e.BatchSize, timeout: e.Timeout, client: client,
	}, nil
}

func (e *AzureEmbedder) Model() string { return e.model }

// Embed sends the texts in batches. Any failed batch fails the whole call: a partial set of vectors is useless.
func (e *AzureEmbedder) Embed(ctx context.Context, texts []string) ([][]float32, error) {
	out := make([][]float32, 0, len(texts))
	for start := 0; start < len(texts); start += e.batch {
		end := min(start+e.batch, len(texts))
		vectors, err := e.embedBatch(ctx, texts[start:end])
		if err != nil {
			return nil, err
		}
		out = append(out, vectors...)
	}
	return out, nil
}

type embeddingResponse struct {
	Data []struct {
		Index     int       `json:"index"`
		Embedding []float32 `json:"embedding"`
	} `json:"data"`
	Usage struct {
		PromptTokens int64 `json:"prompt_tokens"`
	} `json:"usage"`
}

func (e *AzureEmbedder) embedBatch(ctx context.Context, batch []string) (_ [][]float32, failed error) {
	ctx = aiusage.WithTask(ctx, TaskEmbedding)
	ctx, cancel := context.WithTimeout(ctx, e.timeout)
	defer cancel()
	body, err := json.Marshal(map[string]any{"model": e.model, "input": batch, "dimensions": config.EmbeddingDimensions})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("api-key", e.key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "rolecue/1.0")

	var billed int64
	status := 0
	call := aiusage.Start(ctx, config.ProviderAzureFoundry, e.model, "")
	defer func() {
		result := aiusage.Result{Err: failed, HTTPStatus: status}
		if billed > 0 {
			result.Quantities = []aiusage.Quantity{aiusage.Count(aiusage.InputTokens, billed)}
		}
		if failed != nil {
			result.Reason = llmFailureReason(failed)
		}
		call.Finish(context.WithoutCancel(ctx), result)
	}()

	resp, err := e.client.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return nil, ctxErr
		}
		return nil, fmt.Errorf("embedding request failed: %w", scrubbed(err, e.key))
	}
	defer func() { _ = resp.Body.Close() }()
	status = resp.StatusCode
	if resp.StatusCode != http.StatusOK {
		// The body is never read into the error: providers echo request headers, the key included.
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
		delay, _ := strconv.ParseFloat(resp.Header.Get("Retry-After"), 64)
		return nil, &HTTPError{Status: resp.StatusCode, RetryAfter: time.Duration(delay * float64(time.Second))}
	}
	var parsed embeddingResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxEmbeddingResponseBytes)).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("embedding response is not JSON: %w", err)
	}
	billed = parsed.Usage.PromptTokens
	if len(parsed.Data) != len(batch) {
		return nil, fmt.Errorf("embedding response has %d vectors for %d texts", len(parsed.Data), len(batch))
	}
	sort.SliceStable(parsed.Data, func(i, j int) bool { return parsed.Data[i].Index < parsed.Data[j].Index })
	vectors := make([][]float32, len(batch))
	for i, d := range parsed.Data {
		if d.Index != i || len(d.Embedding) != config.EmbeddingDimensions {
			return nil, fmt.Errorf("embedding %d has %d dimensions at index %d, want %d", i, len(d.Embedding), d.Index, config.EmbeddingDimensions)
		}
		vectors[i] = d.Embedding
	}
	return vectors, nil
}

// scrubbed removes the key from a transport error's text, in case a proxy put it there.
func scrubbed(err error, key string) error {
	if key == "" || !strings.Contains(err.Error(), key) {
		return err
	}
	return errors.New(strings.ReplaceAll(err.Error(), key, "***"))
}
