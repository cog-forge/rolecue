package provider

import (
	"context"
	"strings"
	"time"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"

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
func ProvideRoleProfileService(cfg *config.Config, extraction *service.ExtractionService, repo *repository.RoleProfileRepository, questionBank *questionbankservice.Service, roadmap *roadmapservice.Service, store storage.Store) (*service.RoleProfileApplication, error) {
	primary, _ := cfg.TaskLLM(config.TaskJD)
	app, err := service.NewRoleProfileApplication(extraction, repo, questionBank, primary.Timeout)
	if err != nil {
		return nil, err
	}
	// A nil check must not become a non-nil interface.
	if check := ai.NewPostingInputCheck(context.Background(), cfg); check != nil {
		app.WithRequirementChecker(check)
	}
	if checker, err := ai.NewScopeChecker(context.Background(), cfg); err == nil {
		app.WithScopeChecker(checker)
	}
	return app.WithRoadmap(roadmap).WithDocumentDeleter(store), nil
}

// pdfChainBudget is the time the whole model chain has to read one PDF. An upload request has 45 seconds for
// everything, and the parser also keeps half of what is left for Poppler (see rp.AIPDFParser).
const pdfChainBudget = 25 * time.Second

// ProvideJDPDFParser reads a JD PDF, for a Role Profile or a Job Posting, with the models of the JD task: the pages
// are rendered to images and sent down the task's own chain, so the provider the deployment trusts for the task
// (Azure Foundry in production) answers first and the image-capable fallbacks follow. Poppler reads the file as
// text when the whole chain fails, and stays the source of the refusals. Without any image-capable provider,
// Poppler reads alone. The model calls are recorded under rp.PDFReadTask in the AI usage ledger.
func ProvideJDPDFParser(cfg *config.Config, log *logger.Logger) service.PDFParser {
	poppler := service.PopplerParser{}
	route, err := ai.NewVisionRoute(context.Background(), cfg, config.TaskJD, pdfChainBudget)
	if err != nil {
		log.Warn("jd pdf parser: Poppler only", logger.Op("provider.jd_pdf"), logger.Cause(err))
		return poppler
	}
	generate := func(ctx context.Context, messages []*schema.Message) (*schema.Message, error) {
		return ai.Run(ctx, route, func(ctx context.Context, m model.BaseChatModel) (*schema.Message, error) {
			return m.Generate(ctx, messages)
		})
	}
	parser, err := rp.NewAIPDFParser(generate, service.RenderPDFPages, poppler)
	if err != nil {
		log.Warn("jd pdf parser: Poppler only", logger.Op("provider.jd_pdf"), logger.Cause(err))
		return poppler
	}
	log.Info("jd pdf parser: page images through the JD chain, Poppler as fallback", logger.Op("provider.jd_pdf"),
		logger.String("chain", strings.Join(route.Providers(), ", ")))
	return parser
}
func ProvideRoleProfileDocumentApplication(repo *repository.RoleProfileRepository, store storage.Store, uploads *uploadgrant.Flow, parser service.PDFParser) *service.RoleProfileDocumentApplication {
	return service.NewRoleProfileDocumentApplication(repo, store, uploads, parser)
}
func ProvideRoleProfileHandler(app *service.RoleProfileApplication, documents *service.RoleProfileDocumentApplication, roadmap *roadmapservice.Service) *handler.RoleProfileHandler {
	return handler.NewRoleProfileHandler(app, documents).WithRoadmap(roadmap)
}
