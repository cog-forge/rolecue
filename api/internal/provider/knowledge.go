package provider

import (
	"context"
	"net/http"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/extract"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/repository"
	"github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmbudget"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/jackc/pgx/v5/pgxpool"
)

// reverseAnswerTimeout is the model's share of a spoken reverse-question reply (spec: 5 s budget).
const reverseAnswerTimeout = 5 * time.Second

func ProvideKnowledgeRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

// ProvideKnowledgeService builds the Recruiter knowledge base (KAN-416). The library always works; ingestion and
// replies need the embedding deployment (AI_EMBEDDING_MODEL on the Foundry resource). Without it documents wait
// in processing and every reverse question gets the fixed line; the server still starts.
func ProvideKnowledgeService(repo *repository.Repository, store storage.Store, uploads *uploadgrant.Flow, cfg *config.Config, budget llmbudget.Guard, log *logger.Logger) *service.Service {
	s := service.NewService(repo, store)
	s.SetUploads(uploads)
	embeddingReady := false
	if !cfg.AI.EmbeddingEnabled() {
		log.Warn("knowledge base is off: AI_EMBEDDING_MODEL or the Foundry resource is not set", logger.Op("provider.knowledge"))
	} else if embedder, err := ai.NewAzureEmbedder(cfg.AI, &http.Client{}); err != nil {
		log.Warn("knowledge base is off: the embedding client could not be built", logger.Op("provider.knowledge"), logger.Cause(err))
	} else {
		s.SetIngestion(repo, store, extract.New(), embedder)
		embeddingReady = true
	}
	// A practice reverse question needs only the chat model, not the document index, so the answering route is
	// built whether or not the embedding deployment exists. A recruitment question still gets the fixed line
	// without it (AnswerRecruitment checks for the index).
	answerer, err := ai.NewTaskAdapter(context.Background(), cfg, config.TaskReverseAnswer)
	if err != nil {
		log.Warn("reverse-question replies are off: the reverse_answer route could not be built", logger.Op("provider.knowledge"), logger.Cause(err))
		return s
	}
	minSimilarity := 0.0
	if embeddingReady {
		minSimilarity = cfg.AI.Embedding.Resolved().MinSimilarity
	}
	s.SetAnswering(answerer, budget, minSimilarity, reverseAnswerTimeout)
	return s
}

func ProvideKnowledgeHandler(s *service.Service) *handler.KnowledgeHandler {
	return handler.NewKnowledgeHandler(s)
}
