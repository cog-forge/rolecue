package provider

import (
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	"github.com/cog-forge/rolecue/api/internal/features/jobposting/repository"
	"github.com/cog-forge/rolecue/api/internal/features/jobposting/service"
	roleprofileservice "github.com/cog-forge/rolecue/api/internal/features/roleprofile/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/email"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ProvideJobPostingRepository gives the submission's metric-coverage check the session question limit of the
// interview config, the same value the interview start uses.
func ProvideJobPostingRepository(pool *pgxpool.Pool, cfg *config.Config, settings bizsettings.Source) *repository.Repository {
	return repository.NewRepository(pool, repository.WithQuestionLimit(cfg.Interview.QuestionLimit), repository.WithSettingsSource(settings))
}

// ProvideJobPostingService reads JD PDFs with the same Poppler parser as Role Profiles, and emails the Admins
// when a posting is submitted for review through the shared dispatcher. A blank template turns that email off.
func ProvideJobPostingService(repo *repository.Repository, store storage.Store, dispatcher *email.Dispatcher, cfg *config.Config) (*service.Service, error) {
	svc, err := service.New(repo, store, roleprofileservice.PopplerParser{})
	if err != nil {
		return nil, err
	}
	if err := svc.SetNotices(dispatcher, cfg.Auth.PublicURL, cfg.Email.PostingSubmittedTemplateID); err != nil {
		return nil, err
	}
	return svc, nil
}

// ProvideJobPostingExtraction reuses the Role Profile extraction pipeline, with the same time budget
// the Role Profile analysis gives it: every attempt plus a second of slack.
func ProvideJobPostingExtraction(cfg *config.Config, extraction *roleprofileservice.ExtractionService) (*service.Extraction, error) {
	return service.NewExtraction(extraction, time.Duration(cfg.LLM.MaxRetries+1)*cfg.LLM.Timeout+time.Second)
}
func ProvideJobPostingHandler(svc *service.Service, extraction *service.Extraction) *handler.JobPostingHandler {
	return handler.NewJobPostingHandler(svc, extraction)
}
