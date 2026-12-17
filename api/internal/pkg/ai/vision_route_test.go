package ai

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
)

func visionConfig(legacy string, jd config.TaskRoute) *config.Config {
	return &config.Config{
		LLM: config.LLMConfig{Provider: legacy, APIKey: "gemini-key", Model: "gemini-test", Timeout: 30 * time.Second},
		AI: config.AIConfig{
			GroqAPIKey: "groq-key", CloudflareAPIToken: "cf-token", CloudflareAccountID: "acct",
			AzureFoundryAPIKey: "foundry-key", AzureFoundryEndpoint: "https://example.services.ai.azure.com/openai/v1",
			JD: jd,
		},
	}
}

// The chain follows the task: Foundry answers first, the text-only providers are left out, and Gemini stays as
// the last image-capable fallback.
func TestVisionRouteFollowsTheTaskChainWithoutTextOnlyProviders(t *testing.T) {
	cfg := visionConfig(config.ProviderGemini, config.TaskRoute{Provider: config.ProviderAzureFoundry, Model: "gpt-5.4-mini", Fallback: "groq,cloudflare,gemini"})
	r, err := NewVisionRoute(context.Background(), cfg, config.TaskJD, 25*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"azure_foundry:gpt-5.4-mini", "gemini:gemini-test"}
	if got := r.Providers(); !reflect.DeepEqual(got, want) {
		t.Errorf("chain = %v, want %v", got, want)
	}
	for _, e := range r.entries {
		if !e.config.PlainText || e.config.MaxRetries != 0 || e.config.Timeout != 25*time.Second {
			t.Errorf("entry %s: plain=%v retries=%d timeout=%v", e.config.Provider, e.config.PlainText, e.config.MaxRetries, e.config.Timeout)
		}
	}
}

// A deployment that extracts on Groq and has no Gemini in its fallbacks still reads PDFs with the legacy Gemini.
func TestVisionRouteAddsLegacyGeminiWhenTheChainHasNone(t *testing.T) {
	cfg := visionConfig(config.ProviderGemini, config.TaskRoute{Provider: config.ProviderGroq, Model: "openai/gpt-oss-120b", Fallback: "cloudflare"})
	r, err := NewVisionRoute(context.Background(), cfg, config.TaskJD, 25*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := r.Providers(), []string{"gemini:gemini-test"}; !reflect.DeepEqual(got, want) {
		t.Errorf("chain = %v, want %v", got, want)
	}
}

func TestVisionRouteNeedsAnImageCapableProvider(t *testing.T) {
	cfg := visionConfig(config.ProviderGroq, config.TaskRoute{Provider: config.ProviderGroq, Model: "openai/gpt-oss-120b", Fallback: "cloudflare"})
	if _, err := NewVisionRoute(context.Background(), cfg, config.TaskJD, 25*time.Second); !errors.Is(err, ErrNoVisionProvider) {
		t.Fatalf("err = %v, want ErrNoVisionProvider", err)
	}
}
