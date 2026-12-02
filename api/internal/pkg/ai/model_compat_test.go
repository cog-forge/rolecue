package ai

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/cloudwego/eino/schema"

	"github.com/cog-forge/rolecue/api/internal/config"
)

// Groq, Cloudflare and OpenRouter are served by the OpenAI-compatible adapter: the base URL comes from the
// config, and the model keeps the logged wrapper the route relies on.
func TestNewChatModelServesCompatProviders(t *testing.T) {
	for _, provider := range []string{"groq", "cloudflare", "openrouter", config.ProviderAzureFoundry} {
		t.Run(provider, func(t *testing.T) {
			var hits int
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hits++
				if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "Bearer fake-key" {
					t.Errorf("unexpected request %s %q", r.URL.Path, r.Header.Get("Authorization"))
				}
				_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{}"}}]}`))
			}))
			defer srv.Close()
			m, err := NewChatModel(context.Background(), config.LLMConfig{Provider: provider, APIKey: "fake-key", Model: "test-model", Timeout: time.Second, BaseURL: srv.URL})
			if err != nil {
				t.Fatal(err)
			}
			if _, ok := m.(*loggedModel); !ok {
				t.Fatalf("model is %T, want the logged wrapper", m)
			}
			if _, err := m.Generate(context.Background(), []*schema.Message{schema.UserMessage("JSON")}); err != nil || hits != 1 {
				t.Fatalf("hits=%d err=%v", hits, err)
			}
		})
	}
}

// A compat provider without an API root would silently call the zero host; refuse it at construction.
func TestNewChatModelNeedsABaseURLForCompatProviders(t *testing.T) {
	for _, provider := range []string{"groq", "cloudflare", "openrouter", config.ProviderAzureFoundry} {
		t.Run(provider, func(t *testing.T) {
			_, err := NewChatModel(context.Background(), config.LLMConfig{Provider: provider, APIKey: "k", Model: "m", Timeout: time.Second})
			if err == nil {
				t.Fatal("missing base URL accepted")
			}
		})
	}
}

func TestAzureFoundryJDFallback(t *testing.T) {
	const jd = "Backend Engineer. Go is required."
	const valid = `{"title":"Backend Engineer","skills":[{"name":"Go","category":"programming_language","requirement":"required"}],"technologies":[],"domainKnowledge":[]}`
	for _, failure := range []string{"429", "timeout", "invalid output"} {
		t.Run(failure, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/azure/chat/completions":
					if r.Header.Get("Authorization") != "Bearer azure-test-key" {
						t.Error("Azure received the wrong credential")
					}
					switch failure {
					case "429":
						w.Header().Set("Retry-After", "12")
						w.WriteHeader(http.StatusTooManyRequests)
					case "timeout":
						_, _ = io.Copy(io.Discard, r.Body)
						<-r.Context().Done()
					default:
						_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{}"}}]}`))
					}
				case "/groq/chat/completions":
					if r.Header.Get("Authorization") != "Bearer groq-test-key" {
						t.Error("Groq received the wrong credential")
					}
					_, _ = fmt.Fprintf(w, `{"choices":[{"message":{"content":%q}}]}`, valid)
				default:
					t.Error("unexpected request path")
					w.WriteHeader(http.StatusNotFound)
				}
			}))
			defer srv.Close()
			ctx := context.Background()
			route := &Route{task: config.TaskJD, budget: time.Second, health: NewProviderHealth(time.Now)}
			for _, c := range []config.LLMConfig{
				{Provider: config.ProviderAzureFoundry, Model: "mini-deployment", APIKey: "azure-test-key", BaseURL: srv.URL + "/azure", Timeout: time.Second},
				{Provider: config.ProviderGroq, Model: "fallback-deployment", APIKey: "groq-test-key", BaseURL: srv.URL + "/groq", Timeout: time.Second},
			} {
				m, err := NewChatModel(ctx, c)
				if err != nil {
					t.Fatal(err)
				}
				route.entries = append(route.entries, routeEntry{model: m, config: c})
			}
			adapter := &TaskAdapter{route: route}
			out, err := adapter.Extract(ctx, jd)
			if err != nil || out.Title != "Backend Engineer" {
				t.Fatalf("fallback failed with reason %s, title %q", llmFailureReason(err), out.Title)
			}
			if (route.cooling(route.entries[0]) > 0) != (failure == "429") {
				t.Fatal("only an Azure 429 should start a cooldown")
			}
		})
	}
}

func TestNewChatModelServesBedrock(t *testing.T) {
	var uri string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uri = r.RequestURI
		_, _ = w.Write([]byte(`{"output":{"message":{"content":[{"text":"{}"}]}}}`))
	}))
	defer srv.Close()
	m, err := NewChatModel(context.Background(), config.LLMConfig{Provider: "bedrock", APIKey: "k", Model: "openai.gpt-oss-120b-1:0", Timeout: time.Second, BaseURL: srv.URL})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := m.(*loggedModel); !ok {
		t.Fatalf("model is %T, want the logged wrapper", m)
	}
	if _, err := m.Generate(context.Background(), []*schema.Message{schema.UserMessage("JSON")}); err != nil || uri != "/model/openai.gpt-oss-120b-1%3A0/converse" {
		t.Fatalf("uri=%q err=%v", uri, err)
	}
}

func TestNewChatModelNeedsABaseURLForBedrock(t *testing.T) {
	if _, err := NewChatModel(context.Background(), config.LLMConfig{Provider: "bedrock", APIKey: "k", Model: "m", Timeout: time.Second}); err == nil {
		t.Fatal("missing base URL accepted")
	}
}
