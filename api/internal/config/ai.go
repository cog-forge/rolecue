package config

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/spf13/viper"
)

type Task string

const (
	TaskJD         Task = "jd_extraction"
	TaskBank       Task = "question_bank"
	TaskFollowUp   Task = "follow_up"
	TaskEvaluation Task = "evaluation"
	// TaskReverseAnswer answers a Candidate's reverse question at the end of a session (KAN-416).
	TaskReverseAnswer Task = "reverse_answer"
)

var AITasks = []Task{TaskJD, TaskBank, TaskFollowUp, TaskEvaluation, TaskReverseAnswer}

type TaskRoute struct {
	Provider    string        `mapstructure:"provider"`
	Model       string        `mapstructure:"model"`
	Timeout     time.Duration `mapstructure:"timeout"`
	MaxRetries  *int          `mapstructure:"max_retries"`
	Temperature *float32      `mapstructure:"temperature"`
	// Ordered provider:model entries. Models may contain slashes.
	Fallback string `mapstructure:"fallback"`
}
type AIConfig struct {
	GroqAPIKey string `mapstructure:"groq_api_key"`
	// OpenRouterAPIKey is the OpenRouter credential (KAN-386). Env only, never YAML.
	OpenRouterAPIKey string `mapstructure:"openrouter_api_key"`
	// BedrockAPIKey is an Amazon Bedrock API key (a bearer token) and BedrockRegion the region it is called in
	// (default us-east-1) (KAN-386). Env only, never YAML.
	BedrockAPIKey        string    `mapstructure:"bedrock_api_key"`
	BedrockRegion        string    `mapstructure:"bedrock_region"`
	AzureFoundryEndpoint string    `mapstructure:"azure_foundry_endpoint"`
	AzureFoundryAPIKey   string    `mapstructure:"azure_foundry_api_key"`
	JD                   TaskRoute `mapstructure:"jd_extraction"`
	Bank                 TaskRoute `mapstructure:"question_bank"`
	FollowUp             TaskRoute `mapstructure:"follow_up"`
	Evaluation           TaskRoute `mapstructure:"evaluation"`
	ReverseAnswer        TaskRoute `mapstructure:"reverse_answer"`
	// Cloudflare Workers AI credentials for the Clef decision model (KAN-274). Env only, never YAML.
	CloudflareAccountID string `mapstructure:"cloudflare_account_id"`
	CloudflareAPIToken  string `mapstructure:"cloudflare_api_token"`
	// FollowUpDecision puts a decision model in front of the follow-up chat route: it decides whether a
	// follow-up is asked, and the chat route only words it. Empty provider keeps the chat route deciding.
	FollowUpDecision DecisionRoute `mapstructure:"follow_up_decision"`
	// HiringDecision is the decision model behind the Recruiter's "Decide with AI" button: it says whether to
	// hire an interviewed Candidate, and the evaluation chat route writes the reasons. Empty provider turns the
	// feature off.
	HiringDecision DecisionRoute `mapstructure:"hiring_decision"`
	// BankCheck holds the quality checks of a generated question bank (KAN-384).
	BankCheck BankCheckConfig `mapstructure:"question_bank_check"`
	// VideoAnalysis is the analyzer behind the Recruiter's "Analyze video" button. Without an endpoint and a
	// key the feature is off.
	VideoAnalysis VideoAnalysisConfig `mapstructure:"video_analysis"`
	// Embedding is the embedding deployment of the reverse-question knowledge base (KAN-416).
	Embedding EmbeddingConfig `mapstructure:"embedding"`
}

// DecisionRoute configures a decision model. Zero fields take the defaults of FollowUpDecisionRoute.
type DecisionRoute struct {
	Provider string `mapstructure:"provider"`
	Model    string `mapstructure:"model"`
	// Threshold is the yes probability from which a follow-up is asked.
	Threshold float64 `mapstructure:"threshold"`
	// Timeout bounds the decision call; the rest of the live budget is left for the wording or the fallback.
	Timeout time.Duration `mapstructure:"timeout"`
}

const (
	DecisionProviderClef     = "clef"
	defaultDecisionModel     = "clef-flash"
	defaultDecisionThreshold = 0.5
	defaultDecisionTimeout   = 2 * time.Second
	maxDecisionTimeout       = 5 * time.Second
	// The hiring decision reads a whole evaluation, not one answer, and a Recruiter waits for it on purpose,
	// so it has its own defaults: the stronger model and a longer timeout.
	defaultHiringDecisionModel   = "clef"
	defaultHiringDecisionTimeout = 8 * time.Second
	maxHiringDecisionTimeout     = 15 * time.Second
)

var cloudflareAccountID = regexp.MustCompile(`^[0-9a-f]{32}$`)

// awsRegion keeps the region a plain AWS region name, because it becomes part of the API host.
var awsRegion = regexp.MustCompile(`^[a-z]{2}(-[a-z]+)+-[0-9]$`)

// FollowUpDecisionRoute returns the follow-up decision route with defaults filled in. Provider "" means off.
func (c AIConfig) FollowUpDecisionRoute() DecisionRoute {
	return c.FollowUpDecision.withDefaults(defaultDecisionModel, defaultDecisionThreshold, defaultDecisionTimeout)
}

// HiringDecisionRoute returns the hiring decision route with defaults filled in. Provider "" means off.
func (c AIConfig) HiringDecisionRoute() DecisionRoute {
	return c.HiringDecision.withDefaults(defaultHiringDecisionModel, defaultDecisionThreshold, defaultHiringDecisionTimeout)
}

// withDefaults fills the zero fields of an enabled decision route. Provider "" means off.
func (r DecisionRoute) withDefaults(model string, threshold float64, timeout time.Duration) DecisionRoute {
	if r.Provider == "" {
		return DecisionRoute{}
	}
	if r.Model == "" {
		r.Model = model
	}
	if r.Threshold == 0 {
		r.Threshold = threshold
	}
	if r.Timeout == 0 {
		r.Timeout = timeout
	}
	return r
}

// validate checks the fields of an enabled decision route; name is its config key for the message.
func (r DecisionRoute) validate(name string, maxTimeout time.Duration) error {
	if r.Provider == "" {
		return nil
	}
	if r.Provider != DecisionProviderClef {
		return fmt.Errorf("ai.%s: provider must be clef", name)
	}
	if r.Model != "clef" && r.Model != "clef-flash" {
		return fmt.Errorf("ai.%s: model must be clef or clef-flash", name)
	}
	if r.Threshold <= 0 || r.Threshold >= 1 {
		return fmt.Errorf("ai.%s: threshold must be between 0 and 1", name)
	}
	if r.Timeout <= 0 || r.Timeout > maxTimeout {
		return fmt.Errorf("ai.%s: timeout must be positive and at most %s", name, maxTimeout)
	}
	return nil
}

// HasCloudflareCredentials reports whether both Cloudflare values are present and well formed.
func (c AIConfig) HasCloudflareCredentials() bool {
	return cloudflareAccountID.MatchString(c.CloudflareAccountID) &&
		strings.TrimSpace(c.CloudflareAPIToken) != "" && !strings.ContainsAny(c.CloudflareAPIToken, " \r\n\t")
}

func (c AIConfig) validateDecision() error {
	if err := c.validateDecisionRoute("follow_up_decision", c.FollowUpDecisionRoute(), maxDecisionTimeout); err != nil {
		return err
	}
	return c.validateDecisionRoute("hiring_decision", c.HiringDecisionRoute(), maxHiringDecisionTimeout)
}

// validateDecisionRoute checks one decision route and, when it is on, the Cloudflare credentials it needs.
func (c AIConfig) validateDecisionRoute(name string, r DecisionRoute, maxTimeout time.Duration) error {
	if err := r.validate(name, maxTimeout); err != nil || r.Provider == "" {
		return err
	}
	if !cloudflareAccountID.MatchString(c.CloudflareAccountID) {
		return fmt.Errorf("ai.%s: CLOUDFLARE_ACCOUNT_ID must be a 32-character hex account ID", name)
	}
	if !c.HasCloudflareCredentials() {
		return fmt.Errorf("ai.%s: CLOUDFLARE_AI_API_TOKEN is required and must be one token", name)
	}
	return nil
}

func (c AIConfig) Route(task Task) TaskRoute {
	switch task {
	case TaskJD:
		return c.JD
	case TaskBank:
		return c.Bank
	case TaskFollowUp:
		return c.FollowUp
	case TaskEvaluation:
		return c.Evaluation
	case TaskReverseAnswer:
		return c.ReverseAnswer
	}
	return TaskRoute{}
}

// Chat providers a task route may name (KAN-386 added cloudflare and openrouter).
const (
	ProviderGemini       = "gemini"
	ProviderGroq         = "groq"
	ProviderCloudflare   = "cloudflare"
	ProviderOpenRouter   = "openrouter"
	ProviderBedrock      = "bedrock"
	ProviderAzureFoundry = "azure_foundry"

	groqBaseURL       = "https://api.groq.com/openai/v1"
	openRouterBaseURL = "https://openrouter.ai/api/v1"
)

// defaultModel is the model a provider uses when a route names none; "" means the provider has no default.
func (c *Config) defaultModel(task Task, provider string) string {
	small := task == TaskFollowUp
	switch provider {
	case ProviderGemini:
		return c.LLM.Model
	case ProviderGroq:
		if small {
			return "openai/gpt-oss-20b"
		}
		return "openai/gpt-oss-120b"
	case ProviderCloudflare:
		if small {
			return "@cf/openai/gpt-oss-20b"
		}
		return "@cf/openai/gpt-oss-120b"
	case ProviderBedrock:
		if small {
			return "openai.gpt-oss-20b-1:0"
		}
		return "openai.gpt-oss-120b-1:0"
	}
	return ""
}

// fillProvider returns one chain entry: base (which carries the task's timeout and retries) with the provider's
// credential, API root and, when model is empty, default model. Every field that belongs to a provider is set
// here for every provider, so an entry never inherits a key or a host from the entry it was copied from.
func (c *Config) fillProvider(task Task, base LLMConfig, provider, model string) LLMConfig {
	f := base
	f.Provider, f.Model, f.BaseURL, f.APIKey = provider, model, "", ""
	switch provider {
	case ProviderGemini:
		f.APIKey = c.LLM.APIKey
	case ProviderGroq:
		f.APIKey, f.BaseURL = c.AI.GroqAPIKey, groqBaseURL
	case ProviderCloudflare:
		f.APIKey = c.AI.CloudflareAPIToken
		f.BaseURL = "https://api.cloudflare.com/client/v4/accounts/" + c.AI.CloudflareAccountID + "/ai/v1"
	case ProviderOpenRouter:
		f.APIKey, f.BaseURL = c.AI.OpenRouterAPIKey, openRouterBaseURL
	case ProviderBedrock:
		f.APIKey, f.BaseURL = c.AI.BedrockAPIKey, "https://bedrock-runtime."+c.bedrockRegion()+".amazonaws.com"
	case ProviderAzureFoundry:
		f.APIKey = c.AI.AzureFoundryAPIKey
		f.BaseURL = strings.TrimSuffix(strings.TrimRight(strings.TrimSpace(c.AI.AzureFoundryEndpoint), "/"), "/responses")
	}
	if f.Model == "" {
		f.Model = c.defaultModel(task, provider)
	}
	return f
}

func (c *Config) bedrockRegion() string {
	if c.AI.BedrockRegion == "" {
		return "us-east-1"
	}
	return c.AI.BedrockRegion
}

// deterministicTemperature is shared by tasks whose output must be repeatable across runs (grading,
// structured JD extraction and grounded reverse-question answers).
var deterministicTemperature float32 = 0

func defaultTaskTemperature(task Task) *float32 {
	switch task {
	case TaskEvaluation, TaskJD, TaskReverseAnswer:
		return &deterministicTemperature
	default:
		return nil
	}
}

func (c *Config) TaskLLM(task Task) (LLMConfig, []LLMConfig) {
	r := c.AI.Route(task)
	provider := c.LLM.Provider
	if r.Provider != "" {
		provider = r.Provider
	}
	primary := c.LLM
	if r.Timeout != 0 {
		primary.Timeout = r.Timeout
	}
	if r.MaxRetries != nil {
		primary.MaxRetries = *r.MaxRetries
	} else if task == TaskReverseAnswer {
		// A reverse-question reply has 5 s in all: a same-model retry would cut the time of the call and of the
		// fallback, so each entry of that route gets one attempt unless the route says otherwise (KAN-416).
		primary.MaxRetries = 0
	}
	if r.Temperature != nil {
		t := *r.Temperature
		primary.Temperature = &t
	} else if primary.Temperature == nil {
		primary.Temperature = defaultTaskTemperature(task)
	}
	// A route that names no model keeps the legacy model of the legacy provider and takes the default of
	// any other provider.
	model := r.Model
	if model == "" && provider == c.LLM.Provider && provider != ProviderGroq {
		model = c.LLM.Model
	}
	primary = c.fillProvider(task, primary, provider, model)
	var fallback []LLMConfig
	if r.Fallback != "" {
		for _, entry := range strings.Split(r.Fallback, ",") {
			pair := strings.SplitN(strings.TrimSpace(entry), ":", 2)
			name, entryModel := pair[0], ""
			if len(pair) == 2 {
				entryModel = pair[1]
			}
			fallback = append(fallback, c.fillProvider(task, primary, name, entryModel))
		}
	}
	return primary, fallback
}
func bindAI(v *viper.Viper) error {
	for key, env := range map[string]string{
		"ai.groq_api_key":           "GROQ_API_KEY",
		"ai.openrouter_api_key":     "OPENROUTER_API_KEY",
		"ai.bedrock_api_key":        "AWS_BEARER_TOKEN_BEDROCK",
		"ai.bedrock_region":         "BEDROCK_REGION",
		"ai.azure_foundry_endpoint": "AZURE_FOUNDRY_ENDPOINT",
		"ai.azure_foundry_api_key":  "AZURE_FOUNDRY_API_KEY",
		"ai.cloudflare_account_id":  "CLOUDFLARE_ACCOUNT_ID",
		"ai.cloudflare_api_token":   "CLOUDFLARE_AI_API_TOKEN",
	} {
		if err := v.BindEnv(key, env); err != nil {
			return err
		}
	}
	for _, route := range []string{"follow_up_decision", "hiring_decision"} {
		for _, field := range []string{"provider", "model", "threshold", "timeout"} {
			key := "ai." + route + "." + field
			if err := v.BindEnv(key, strings.ToUpper(strings.ReplaceAll(key, ".", "_"))); err != nil {
				return err
			}
		}
	}
	if err := bindBankCheck(v); err != nil {
		return err
	}
	for key, env := range videoAnalysisEnv {
		if err := v.BindEnv(key, env); err != nil {
			return err
		}
	}
	for key, env := range embeddingEnv {
		if err := v.BindEnv(key, env); err != nil {
			return err
		}
	}
	for _, task := range AITasks {
		for _, field := range []string{"provider", "model", "timeout", "max_retries", "temperature", "fallback"} {
			key := "ai." + string(task) + "." + field
			if err := v.BindEnv(key, strings.ToUpper(strings.ReplaceAll(key, ".", "_"))); err != nil {
				return err
			}
		}
	}
	return nil
}
func (c *Config) validateAI() error {
	if err := c.AI.validateDecision(); err != nil {
		return err
	}
	if err := c.AI.BankCheck.validate(); err != nil {
		return err
	}
	if err := c.AI.VideoAnalysis.validate(); err != nil {
		return err
	}
	if err := c.AI.validateEmbedding(); err != nil {
		return err
	}
	for _, task := range AITasks {
		if c.AI.Route(task) == (TaskRoute{}) {
			continue
		} // Preserve legacy optional LLM setup.
		p, fallback := c.TaskLLM(task)
		for _, m := range append([]LLMConfig{p}, fallback...) {
			switch m.Provider {
			case ProviderGemini, ProviderGroq, ProviderOpenRouter:
			case ProviderCloudflare:
				if !cloudflareAccountID.MatchString(c.AI.CloudflareAccountID) {
					return fmt.Errorf("ai.%s: CLOUDFLARE_ACCOUNT_ID must be a 32-character hex account ID", task)
				}
				if strings.ContainsAny(m.APIKey, " \t") {
					return fmt.Errorf("ai.%s: CLOUDFLARE_AI_API_TOKEN must be one token", task)
				}
			case ProviderBedrock:
				if !awsRegion.MatchString(c.bedrockRegion()) {
					return fmt.Errorf("ai.%s: BEDROCK_REGION must be an AWS region such as us-east-1", task)
				}
			case ProviderAzureFoundry:
				u, err := url.Parse(m.BaseURL)
				if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.ForceQuery || u.RawQuery != "" || strings.Contains(m.BaseURL, "#") || !strings.HasSuffix(u.EscapedPath(), "/openai/v1") {
					return fmt.Errorf("ai.%s: AZURE_FOUNDRY_ENDPOINT must be an HTTPS Azure OpenAI v1 base URL or Responses endpoint", task)
				}
			default:
				return fmt.Errorf("ai.%s: provider must be gemini, groq, cloudflare, openrouter, bedrock or azure_foundry", task)
			}
			if strings.TrimSpace(m.Model) == "" || strings.ContainsAny(m.Model, " \r\n\t") {
				return fmt.Errorf("ai.%s: model is required and must be one ID", task)
			}
			if strings.TrimSpace(m.APIKey) == "" || strings.ContainsAny(m.APIKey, "\r\n") {
				return fmt.Errorf("ai.%s: %s API key is required and must not contain newlines", task, m.Provider)
			}
			if m.Timeout <= 0 || m.Timeout > 10*time.Minute || m.MaxRetries < 0 || m.MaxRetries > 3 {
				return fmt.Errorf("ai.%s: timeout must be positive and at most 10m; max_retries must be 0-3", task)
			}
			if m.Temperature != nil && !(*m.Temperature >= 0 && *m.Temperature <= 2) {
				return fmt.Errorf("ai.%s: temperature must be between 0 and 2", task)
			}
		}
	}
	return nil
}
