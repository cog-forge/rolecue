package provider

import (
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
)

func pdfTestConfig(legacyProvider string, jd config.TaskRoute) *config.Config {
	return &config.Config{
		LLM: config.LLMConfig{Provider: legacyProvider, APIKey: "legacy-key", Model: "legacy-model", Timeout: 30 * time.Second},
		AI:  config.AIConfig{GroqAPIKey: "groq-key", JD: jd},
	}
}

// A deployment that runs extraction on Groq still reads PDFs with Gemini when the legacy LLM_* settings are
// Gemini: the PDF model does not follow the extraction route.
func TestPDFModelDoesNotDependOnTheExtractionProvider(t *testing.T) {
	cfg := pdfTestConfig(config.ProviderGemini, config.TaskRoute{Provider: config.ProviderGroq, Model: "openai/gpt-oss-120b"})
	got, ok := pdfModel(cfg)
	if !ok || got.Provider != config.ProviderGemini || got.APIKey != "legacy-key" {
		t.Fatalf("pdfModel = %+v, %v; want the legacy Gemini model", got, ok)
	}
}

func TestPDFModelIsAbsentWithoutGemini(t *testing.T) {
	cfg := pdfTestConfig(config.ProviderGroq, config.TaskRoute{Provider: config.ProviderGroq, Model: "openai/gpt-oss-120b"})
	if got, ok := pdfModel(cfg); ok {
		t.Fatalf("pdfModel = %+v, want none: no Gemini model is configured", got)
	}
}

func TestPDFModelNeedsAKey(t *testing.T) {
	cfg := pdfTestConfig(config.ProviderGemini, config.TaskRoute{})
	cfg.LLM.APIKey = ""
	if _, ok := pdfModel(cfg); ok {
		t.Fatal("a Gemini model without a key cannot read PDFs")
	}
}
