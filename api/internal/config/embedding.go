package config

import (
	"fmt"
	"strings"
	"time"
)

// EmbeddingDimensions is the size of every stored vector: recruiter_document_passages.embedding is vector(1536).
// Vectors from different models or sizes cannot be compared, so this is not configurable.
const EmbeddingDimensions = 1536

// EmbeddingConfig is the embedding deployment of the reverse-question knowledge base (KAN-416). It runs on the
// Azure Foundry resource of AZURE_FOUNDRY_ENDPOINT with AZURE_FOUNDRY_API_KEY and has no fallback: a vector from
// another model would not compare with the stored ones.
type EmbeddingConfig struct {
	// Model is the Foundry deployment name (AI_EMBEDDING_MODEL). Empty turns the knowledge base off.
	Model string `mapstructure:"model"`
	// Timeout bounds one request (AI_EMBEDDING_TIMEOUT).
	Timeout time.Duration `mapstructure:"timeout"`
	// BatchSize is how many texts one request carries (AI_EMBEDDING_BATCH_SIZE).
	BatchSize int `mapstructure:"batch_size"`
	// MinSimilarity is the relevance gate of reverse-question replies (KNOWLEDGE_MIN_SIMILARITY): below this
	// cosine similarity of the best passage the interviewer says the fixed line without a model call.
	MinSimilarity float64 `mapstructure:"min_similarity"`
}

const (
	defaultEmbeddingTimeout   = 10 * time.Second
	defaultEmbeddingBatchSize = 64
	defaultMinSimilarity      = 0.30
	maxEmbeddingBatchSize     = 2048
)

// Resolved returns the settings with their defaults filled in.
func (c EmbeddingConfig) Resolved() EmbeddingConfig {
	c.Model = strings.TrimSpace(c.Model)
	if c.Timeout <= 0 {
		c.Timeout = defaultEmbeddingTimeout
	}
	if c.BatchSize <= 0 {
		c.BatchSize = defaultEmbeddingBatchSize
	}
	if c.MinSimilarity == 0 {
		c.MinSimilarity = defaultMinSimilarity
	}
	return c
}

// EmbeddingEnabled reports whether the knowledge base can embed: a deployment name and the Foundry resource.
func (c AIConfig) EmbeddingEnabled() bool {
	return strings.TrimSpace(c.Embedding.Model) != "" && strings.TrimSpace(c.AzureFoundryEndpoint) != "" &&
		strings.TrimSpace(c.AzureFoundryAPIKey) != ""
}

func (c AIConfig) validateEmbedding() error {
	e := c.Embedding.Resolved()
	if e.Model == "" {
		return nil
	}
	if strings.TrimSpace(c.AzureFoundryEndpoint) == "" || strings.TrimSpace(c.AzureFoundryAPIKey) == "" {
		return fmt.Errorf("ai.embedding: AI_EMBEDDING_MODEL needs AZURE_FOUNDRY_ENDPOINT and AZURE_FOUNDRY_API_KEY")
	}
	if e.Timeout > time.Minute {
		return fmt.Errorf("ai.embedding: timeout must be at most 1m")
	}
	if e.MinSimilarity < 0 || e.MinSimilarity > 1 {
		return fmt.Errorf("ai.embedding: KNOWLEDGE_MIN_SIMILARITY must be between 0 and 1")
	}
	if e.BatchSize > maxEmbeddingBatchSize {
		return fmt.Errorf("ai.embedding: batch size must be at most %d", maxEmbeddingBatchSize)
	}
	return nil
}

var embeddingEnv = map[string]string{
	"ai.embedding.model":          "AI_EMBEDDING_MODEL",
	"ai.embedding.timeout":        "AI_EMBEDDING_TIMEOUT",
	"ai.embedding.batch_size":     "AI_EMBEDDING_BATCH_SIZE",
	"ai.embedding.min_similarity": "KNOWLEDGE_MIN_SIMILARITY",
}
