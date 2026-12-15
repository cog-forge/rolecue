package ai

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/cloudwego/eino-ext/components/model/gemini"
	"github.com/cloudwego/eino/components/model"
	"google.golang.org/genai"

	"github.com/cog-forge/rolecue/api/internal/config"
)

func NewChatModel(ctx context.Context, cfg config.LLMConfig) (model.BaseChatModel, error) {
	compat := cfg.Provider == config.ProviderGroq || cfg.Provider == config.ProviderCloudflare || cfg.Provider == config.ProviderOpenRouter || cfg.Provider == config.ProviderAzureFoundry
	bedrock := cfg.Provider == config.ProviderBedrock
	if !compat && !bedrock && cfg.Provider != config.ProviderGemini {
		return nil, fmt.Errorf("unsupported LLM provider %q: expected gemini, groq, cloudflare, openrouter, bedrock or azure_foundry", cfg.Provider)
	}
	if strings.TrimSpace(cfg.APIKey) == "" || strings.ContainsAny(cfg.APIKey, "\r\n") {
		return nil, fmt.Errorf("LLM API key is required and must not contain newlines")
	}
	if strings.TrimSpace(cfg.Model) == "" {
		return nil, fmt.Errorf("LLM model is required")
	}
	if cfg.Timeout <= 0 {
		return nil, fmt.Errorf("LLM timeout must be positive")
	}
	if compat || bedrock {
		if strings.TrimSpace(cfg.BaseURL) == "" {
			return nil, fmt.Errorf("%s API base URL is required", cfg.Provider)
		}
		build := newOpenAICompat
		if bedrock {
			build = newBedrock
		}
		inner, err := build(cfg)
		if err != nil {
			return nil, err
		}
		return &loggedModel{inner: metered(inner, cfg.Provider, cfg.Model), provider: cfg.Provider, model: cfg.Model}, nil
	}
	attempts := int32(1)
	client, err := genai.NewClient(ctx, &genai.ClientConfig{
		Backend:    genai.BackendGeminiAPI,
		APIKey:     cfg.APIKey,
		HTTPClient: &http.Client{Timeout: cfg.Timeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		HTTPOptions: genai.HTTPOptions{
			Timeout: &cfg.Timeout,
			// The application owns retries; one Generate must make one API attempt.
			RetryOptions: &genai.HTTPRetryOptions{Attempts: &attempts},
		},
	})
	if err != nil {
		return nil, fmt.Errorf("create Gemini client: %w", err)
	}
	geminiConfig := &gemini.Config{Client: client, Model: cfg.Model}
	if cfg.MaxOutputTokens > 0 {
		maxTokens := cfg.MaxOutputTokens
		geminiConfig.MaxTokens = &maxTokens
	}
	// Gemini 3 models are tuned for their default temperature; lowering it can degrade output or loop.
	if cfg.Temperature != nil && !strings.HasPrefix(strings.ToLower(cfg.Model), "gemini-3") {
		temp := *cfg.Temperature
		geminiConfig.Temperature = &temp
	}
	inner, err := gemini.NewChatModel(ctx, geminiConfig)
	if err != nil {
		return nil, err
	}
	return &loggedModel{inner: metered(inner, cfg.Provider, cfg.Model), provider: cfg.Provider, model: cfg.Model}, nil
}
