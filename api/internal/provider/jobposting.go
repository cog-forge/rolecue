package provider

import (
	"context"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/ai"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/jobposting/repository"
	"github.com/cog-forge/rolecue/api/internal/features/jobposting/service"
	roleprofileservice "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ProvideJobPostingRepository gives the submission's metric-coverage check the session question limit of the
// interview config, the same value the interview start uses.
func ProvideJobPostingRepository(pool *pgxpool.Pool, cfg *config.Config, settings bizsettings.Source) *repository.Repository {
	return repository.NewRepository(pool, repository.WithQuestionLimit(cfg.Interview.QuestionLimit), repository.WithSettingsSource(settings))
}

// ProvideJobPostingService reads JD PDFs with the same parser as Role Profiles (ProvideJDPDFParser: the JD model
// chain reads the page images, Poppler is the fallback), and emails the Admins
// when a posting is submitted for review through the shared dispatcher. A blank template turns that email off.
// It also gives the service the Clef plausibility check of requirement names, unless it is off or the
// Cloudflare credentials are missing: a save then carries no warnings.
func ProvideJobPostingService(repo *repository.Repository, store storage.Store, uploads *uploadgrant.Flow, parser roleprofileservice.PDFParser, dispatcher *email.Dispatcher, cfg *config.Config, log *logger.Logger, c cache.Store) (*service.Service, error) {
	svc, err := service.New(repo, store, parser)
	if err != nil {
		return nil, err
	}
	svc.SetCache(c)
	svc.SetUploads(uploads)
	if err := svc.SetNotices(dispatcher, cfg.Auth.PublicURL, cfg.Email.PostingSubmittedTemplateID); err != nil {
		return nil, err
	}
	if checker, err := ai.NewScopeChecker(context.Background(), cfg); err == nil {
		svc.SetScopeChecker(checker)
	}
	// A nil *PostingInputCheck must not become a non-nil interface, or every edit would read the posting first.
	if check := ai.NewPostingInputCheck(logger.ToContext(context.Background(), log), cfg); check != nil {
		svc.SetInputChecker(check)
	}
	// Without a usable model route the Recruiter decides about the questions without the AI's comparison.
	comparer, err := ai.NewPostingQuestionComparer(context.Background(), cfg)
	if err != nil {
		log.Warn("job posting question comparison is off: evaluation model route could not be built", logger.Op("provider.question_impact"), logger.Cause(err))
	} else {
		svc.SetQuestionComparer(comparer)
	}
	return svc, nil
}

// ProvideJobPostingExtraction reuses the Role Profile extraction pipeline, with the same time budget
// the Role Profile analysis gives it: every attempt plus a second of slack.
func ProvideJobPostingExtraction(cfg *config.Config, extraction *roleprofileservice.ExtractionService) (*service.Extraction, error) {
	return service.NewExtraction(extraction, time.Duration(cfg.LLM.MaxRetries+1)*cfg.LLM.Timeout+time.Second)
}

// ProvideJobPostingDraftChecks gives Recruiters the AI check of an unsaved posting. Without a usable model route
// it is off: a posting is then saved unchecked.
func ProvideJobPostingDraftChecks(cfg *config.Config, log *logger.Logger) *service.DraftChecks {
	checker, err := ai.NewPostingDraftChecker(context.Background(), cfg)
	if err != nil {
		log.Warn("job posting draft check is off: evaluation model route could not be built", logger.Op("provider.draft_check"), logger.Cause(err))
		return service.NewDraftChecks(nil)
	}
	return service.NewDraftChecks(checker)
}
func ProvideJobPostingHandler(svc *service.Service, extraction *service.Extraction, drafts *service.DraftChecks) *handler.JobPostingHandler {
	return handler.NewJobPostingHandler(svc, extraction, drafts)
}
