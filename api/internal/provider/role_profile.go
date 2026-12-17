package provider

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	questionbankservice "github.com/cog-forge/rolecue/api/internal/features/questionbank/service"
	roadmapservice "github.com/cog-forge/rolecue/api/internal/features/roadmap/service"
	rp "github.com/cog-forge/rolecue/api/internal/features/roleprofile/provider"
	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/repository"
	"github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideRoleProfileRepository(pool *pgxpool.Pool) *repository.RoleProfileRepository {
	return repository.NewRoleProfileRepository(pool)
}
func ProvideRoleProfileExtraction(cfg *config.Config) (*service.ExtractionService, error) {
	model, err := ai.NewTaskAdapter(context.Background(), cfg, config.TaskJD)
	if err != nil {
		return nil, err
	}
	retries := 0
	if cfg.AI.Route(config.TaskJD) == (config.TaskRoute{}) {
		retries = cfg.LLM.MaxRetries
	}
	return service.NewExtractionService(model, retries)
}
func ProvideRoleProfileService(cfg *config.Config, extraction *service.ExtractionService, repo *repository.RoleProfileRepository, questionBank *questionbankservice.Service, roadmap *roadmapservice.Service) (*service.RoleProfileApplication, error) {
	primary, _ := cfg.TaskLLM(config.TaskJD)
	app, err := service.NewRoleProfileApplication(extraction, repo, questionBank, primary.Timeout)
	if err != nil {
		return nil, err
	}
	return app.WithRoadmap(roadmap), nil
}

// ProvideRoleProfilePDFParser reads a Role Profile PDF with the model when the JD task runs on Gemini, which
// accepts PDF input, and always keeps Poppler as the fallback. Any other provider reads PDFs with Poppler only.
func ProvideRoleProfilePDFParser(cfg *config.Config) service.PDFParser {
	poppler := service.PopplerParser{}
	primary, _ := cfg.TaskLLM(config.TaskJD)
	if primary.Provider != config.ProviderGemini {
		return poppler
	}
	// A transcription is longer than an extraction reply, so it gets a larger output cap and its own timeout.
	primary.MaxOutputTokens = 8192
	primary.Timeout = 60 * time.Second
	chatModel, err := ai.NewChatModel(context.Background(), primary)
	if err != nil {
		return poppler
	}
	parser, err := rp.NewAIPDFParser(chatModel, poppler)
	if err != nil {
		return poppler
	}
	return parser
}
func ProvideRoleProfileDocumentApplication(repo *repository.RoleProfileRepository, store storage.Store, uploads *uploadgrant.Flow, parser service.PDFParser) *service.RoleProfileDocumentApplication {
	return service.NewRoleProfileDocumentApplication(repo, store, uploads, parser)
}
func ProvideRoleProfileHandler(app *service.RoleProfileApplication, documents *service.RoleProfileDocumentApplication, roadmap *roadmapservice.Service) *handler.RoleProfileHandler {
	return handler.NewRoleProfileHandler(app, documents).WithRoadmap(roadmap)
}
