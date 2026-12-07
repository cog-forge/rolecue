package provider

import (
	"github.com/cog-forge/rolecue/api/internal/config"
	interviewservice "github.com/cog-forge/rolecue/api/internal/features/interview/service"
	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/repository"
	"github.com/cog-forge/rolecue/api/internal/features/videoanalysis/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/contentunderstanding"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The interview recording service gives the analyzer its read link.
var _ service.Recordings = (*interviewservice.RecordingService)(nil)

func ProvideVideoAnalysisRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}

// ProvideVideoAnalyzer builds the Content Understanding client from ai.video_analysis. Without an endpoint and
// a key, or when the settings cannot build a client, it returns nil: the feature is then off and reports
// itself unavailable instead of stopping the server.
func ProvideVideoAnalyzer(cfg *config.Config, log *logger.Logger) service.Analyzer {
	settings := cfg.AI.VideoAnalysis
	if !settings.Enabled() {
		return nil
	}
	settings = settings.Resolved()
	client, err := contentunderstanding.New(contentunderstanding.Config{
		Endpoint: settings.Endpoint, APIKey: settings.APIKey, AnalyzerID: settings.AnalyzerID, APIVersion: settings.APIVersion,
	})
	if err != nil {
		log.Warn("video analysis is off: its client could not be built", logger.Op("provider.video_analyzer"), logger.Cause(err))
		return nil
	}
	return client
}

func ProvideVideoAnalysisService(repo *repository.Repository, recordings *interviewservice.RecordingService, analyzer service.Analyzer, cfg *config.Config) (*service.Service, error) {
	return service.New(repo, recordings, analyzer, service.Settings{Timeout: cfg.AI.VideoAnalysis.Resolved().Timeout})
}

func ProvideVideoAnalysisHandler(svc *service.Service) *handler.VideoAnalysisHandler {
	return handler.NewVideoAnalysisHandler(svc)
}
