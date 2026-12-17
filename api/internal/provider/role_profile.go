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
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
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

// pdfModelTimeout is the client timeout of the PDF model; the parser also bounds each call by the request's own
// deadline (see rp.AIPDFParser), so this is only the ceiling.
const pdfModelTimeout = 25 * time.Second

// pdfModel picks the model that reads Role Profile PDFs: the first Gemini entry of the JD route (primary, then
// fallbacks), else the legacy LLM_* settings when they are Gemini. Gemini is the provider that takes a PDF as
// input, so the choice does not depend on which provider answers the extraction itself: a deployment that runs
// extraction on Groq or Azure Foundry still reads scanned PDFs with Gemini.
func pdfModel(cfg *config.Config) (config.LLMConfig, bool) {
	primary, fallbacks := cfg.TaskLLM(config.TaskJD)
	for _, candidate := range append(append([]config.LLMConfig{primary}, fallbacks...), cfg.LLM) {
		if candidate.Provider == config.ProviderGemini && candidate.APIKey != "" && candidate.Model != "" {
			return candidate, true
		}
	}
	return config.LLMConfig{}, false
}

// ProvideRoleProfilePDFParser reads a Role Profile PDF with a Gemini model when one is configured, and always
// keeps Poppler as the fallback. Without a Gemini model, Poppler reads PDFs alone.
func ProvideRoleProfilePDFParser(cfg *config.Config, log *logger.Logger) service.PDFParser {
	poppler := service.PopplerParser{}
	chosen, ok := pdfModel(cfg)
	if !ok {
		log.Info("role profile pdf parser: Poppler only (no Gemini model configured)", logger.Op("provider.roleprofile_pdf"))
		return poppler
	}
	// A transcription is longer than an extraction reply, so it gets a larger output cap. One attempt only:
	// a retry would spend the time Poppler needs as the fallback.
	chosen.MaxOutputTokens = 8192
	chosen.Timeout = pdfModelTimeout
	chosen.MaxRetries = 0
	chatModel, err := ai.NewChatModel(context.Background(), chosen)
	if err != nil {
		log.Warn("role profile pdf parser: Poppler only (model could not be built)", logger.Op("provider.roleprofile_pdf"), logger.Cause(err))
		return poppler
	}
	parser, err := rp.NewAIPDFParser(chatModel, poppler)
	if err != nil {
		log.Warn("role profile pdf parser: Poppler only", logger.Op("provider.roleprofile_pdf"), logger.Cause(err))
		return poppler
	}
	log.Info("role profile pdf parser: Gemini with Poppler fallback", logger.Op("provider.roleprofile_pdf"), logger.String("model", chosen.Model))
	return parser
}
func ProvideRoleProfileDocumentApplication(repo *repository.RoleProfileRepository, store storage.Store, uploads *uploadgrant.Flow, parser service.PDFParser) *service.RoleProfileDocumentApplication {
	return service.NewRoleProfileDocumentApplication(repo, store, uploads, parser)
}
func ProvideRoleProfileHandler(app *service.RoleProfileApplication, documents *service.RoleProfileDocumentApplication, roadmap *roadmapservice.Service) *handler.RoleProfileHandler {
	return handler.NewRoleProfileHandler(app, documents).WithRoadmap(roadmap)
}
