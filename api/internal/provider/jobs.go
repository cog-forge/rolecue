package provider

import (
	"cmp"
	"context"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	applicationservice "github.com/cog-forge/rolecue/api/internal/features/application/service"
	"github.com/cog-forge/rolecue/api/internal/features/interview/repository"
	"github.com/cog-forge/rolecue/api/internal/features/interview/service"
	knowledgeservice "github.com/cog-forge/rolecue/api/internal/features/knowledge/service"
	"github.com/cog-forge/rolecue/api/internal/features/qbank2"
	roadmapservice "github.com/cog-forge/rolecue/api/internal/features/roadmap/service"
	videoanalysisservice "github.com/cog-forge/rolecue/api/internal/features/videoanalysis/service"
	walletservice "github.com/cog-forge/rolecue/api/internal/features/wallet/service"
	"github.com/cog-forge/rolecue/api/internal/pkg/jobs"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The recording upkeep uses the interview repository; the build fails if a signature drifts.
var (
	_ service.RecordingUpkeepRepository = (*repository.Repository)(nil)
	_ service.RetentionRepository       = (*repository.Repository)(nil)
)

// defaultRecordingGrace is the team decision (2026-11-03) used only when the jobs are off and unvalidated.
const defaultRecordingGrace = 5 * time.Minute

// System job names. They name the advisory lock of each job and appear in the logs.
const (
	jobAbandonedSessions   = "interview.abandoned_sessions"
	jobTimedOutSessions    = "interview.timed_out_sessions"
	jobEvaluationRetry     = "interview.evaluation_retry"
	jobStaleRecordings     = "interview.stale_recordings"
	jobRecordingRetention  = "interview.recording_retention"
	jobCVRetention         = "application.cv_retention"
	jobTranscriptRetention = "interview.transcript_retention"
	jobRoadmapCatchup      = "roadmap.catchup"
	jobInterviewReminders  = "application.interview_reminders"
	jobVideoAnalysis       = "videoanalysis.process"
	jobKnowledgeIngest     = "knowledge.ingest"
	jobPendingTopUps       = "wallet.pending_topups"
	jobBankCapacity        = "questionbank.capacity_expiry"
	jobWalletReconcile     = "wallet.reconcile_pending"
	jobAbandonedUploads    = "upload.abandoned"
)

func ProvideRecordingUpkeep(repo *repository.Repository, store storage.Store, cfg *config.Config, settings bizsettings.Source) (*service.RecordingUpkeep, error) {
	grace := cfg.Jobs.StaleRecordings.Grace
	if grace <= 0 {
		// Only reachable with the jobs switched off as a whole, when the settings are not validated; the
		// upkeep then never runs, so the 5-minute decision stands in.
		grace = defaultRecordingGrace
	}
	upkeep, err := service.NewRecordingUpkeep(repo, store, grace)
	if err != nil {
		return nil, err
	}
	upkeep.SetSettingsSource(settings)
	if cfg.Retention.Enabled {
		upkeep.WithRetention(repo, service.RetentionPolicy{CVDays: cfg.Retention.CVDays, TranscriptDays: cfg.Retention.TranscriptDays})
	}
	return upkeep, nil
}

// ProvideSystemJobs builds the System Handler's job runner (KAN-174) with every enabled job. main starts
// it with the API and stops it on shutdown. With jobs.enabled off the runner has no job.
func ProvideSystemJobs(cfg *config.Config, pool *pgxpool.Pool, interviews *service.Service, upkeep *service.RecordingUpkeep, roadmapCatchUp *roadmapservice.CatchUp, applications *applicationservice.Service, videoAnalysis *videoanalysisservice.Service, knowledge *knowledgeservice.Service, wallets *walletservice.Service, bank *qbank2.Service, uploads *uploadgrant.Flow, log *logger.Logger) (*jobs.Runner, error) {
	locker, err := jobs.NewPostgresLocker(pool)
	if err != nil {
		return nil, err
	}
	settings := cfg.Jobs
	if !settings.Enabled {
		log.Warn("System jobs are switched off (JOBS_ENABLED=false): idle interviews are not ended and recordings are not maintained")
		return jobs.New(locker, nil)
	}
	candidates := []struct {
		enabled bool
		job     jobs.Job
	}{
		{settings.AbandonedSessions.Enabled, jobs.Job{
			Name: jobAbandonedSessions, Interval: settings.AbandonedSessions.Interval,
			Run: countRun(jobAbandonedSessions, "ended", interviews.AbandonIdle),
		}},
		// The interview time limit's safety net: ends recruitment sessions past their deadline plus the
		// answer grace whose socket dropped. It shares the abandonment switch and pace (no new setting).
		{settings.AbandonedSessions.Enabled, jobs.Job{
			Name: jobTimedOutSessions, Interval: settings.AbandonedSessions.Interval,
			Run: countRun(jobTimedOutSessions, "ended", interviews.EndTimedOut),
		}},
		// Re-runs the evaluation of a completed recruitment interview whose run failed or died with its process,
		// so recovery (N-6) does not wait for a Candidate to complete again. Shares the abandonment switch and pace.
		{settings.AbandonedSessions.Enabled, jobs.Job{
			Name: jobEvaluationRetry, Interval: settings.AbandonedSessions.Interval,
			Run: countRun(jobEvaluationRetry, "retried", interviews.RetryEvaluations),
		}},
		{settings.StaleRecordings.Enabled, jobs.Job{
			Name: jobStaleRecordings, Interval: settings.StaleRecordings.Interval,
			Run: countRun(jobStaleRecordings, "failed", upkeep.FailStale),
		}},
		{settings.RecordingRetention.Enabled, jobs.Job{
			Name: jobRecordingRetention, Interval: settings.RecordingRetention.Interval,
			Run: countRun(jobRecordingRetention, "purged", upkeep.PurgeExpired),
		}},
		// Links evaluated practice results the evaluation hook missed to their Roadmap topics (KAN-351).
		{settings.RoadmapCatchup.Enabled, jobs.Job{
			Name: jobRoadmapCatchup, Interval: settings.RoadmapCatchup.Interval,
			Run: countRun(jobRoadmapCatchup, "linked", roadmapCatchUp.Run),
		}},
		// Reminds a Candidate once that the interview deadline is near; the lead time is configurable.
		{settings.InterviewReminders.Enabled, jobs.Job{
			Name: jobInterviewReminders, Interval: settings.InterviewReminders.Interval,
			Run: countRun(jobInterviewReminders, "reminded", func(ctx context.Context, now time.Time) (int, error) {
				return applications.SendInterviewReminders(ctx, now, settings.InterviewReminders.Lead)
			}),
		}},
		// Starts the queued video analyses and reads the running ones; it does nothing while the analyzer is off.
		{settings.VideoAnalysis.Enabled && cfg.AI.VideoAnalysis.Enabled(), jobs.Job{
			Name: jobVideoAnalysis, Interval: settings.VideoAnalysis.Interval,
			Run: countRun(jobVideoAnalysis, "finished", videoAnalysis.Process),
		}},
		// Extracts, splits and embeds the Recruiter documents waiting in processing (KAN-416); idle without an
		// embedding deployment.
		{settings.KnowledgeIngest.Enabled && cfg.AI.EmbeddingEnabled(), jobs.Job{
			Name: jobKnowledgeIngest, Interval: settings.KnowledgeIngest.Interval,
			Run: countRun(jobKnowledgeIngest, "processed", knowledge.Ingest),
		}},
		// Fails the coin top-ups that were never paid, after asking PayOS.
		{settings.PendingTopUps.Enabled, jobs.Job{
			Name: jobPendingTopUps, Interval: settings.PendingTopUps.Interval,
			Run: countRun(jobPendingTopUps, "settled", wallets.ExpirePendingTopUps),
		}},
		// Archives, then deletes, the Question Bank items over the limit once bought capacity expired. It shares
		// the recording retention's pace: both work in days.
		{true, jobs.Job{
			Name: jobBankCapacity, Interval: cmp.Or(settings.RecordingRetention.Interval, time.Hour),
			Run: countRun(jobBankCapacity, "changed", bank.EnforceCapacityExpiry),
		}},
		// Settles pending PayOS top-ups whose webhook was lost and whose payer never returned (N-6).
		{settings.WalletReconcile.Enabled, jobs.Job{
			Name: jobWalletReconcile, Interval: settings.WalletReconcile.Interval,
			Run: countRun(jobWalletReconcile, "settled", wallets.ReconcilePending),
		}},
		// Deletes presigned uploads nobody completed and stored documents nobody attached (docs/uploads.md).
		// Always on, like the capacity expiry: it only removes objects no record points at.
		{true, jobs.Job{
			Name: jobAbandonedUploads, Interval: 15 * time.Minute,
			Run: countRun(jobAbandonedUploads, "deleted", uploads.SweepAbandoned),
		}},
		// Personal-data retention (KAN-281), off unless RETENTION_ENABLED; paced like the recording retention.
		{cfg.Retention.Enabled, jobs.Job{
			Name: jobCVRetention, Interval: settings.RecordingRetention.Interval,
			Run: countRun(jobCVRetention, "purged", upkeep.PurgeExpiredCVs),
		}},
		{cfg.Retention.Enabled, jobs.Job{
			Name: jobTranscriptRetention, Interval: settings.RecordingRetention.Interval,
			Run: countRun(jobTranscriptRetention, "cleared", upkeep.ClearExpiredTranscripts),
		}},
	}
	enabled := make([]jobs.Job, 0, len(candidates))
	for _, candidate := range candidates {
		if !candidate.enabled {
			log.Info("System job disabled", logger.String("job", candidate.job.Name))
			continue
		}
		enabled = append(enabled, candidate.job)
	}
	return jobs.New(locker, nil, enabled...)
}

// countRun adapts a job that reports how many rows it changed, and logs the count when it is not zero.
func countRun(name, verb string, run func(ctx context.Context, now time.Time) (int, error)) func(ctx context.Context, now time.Time) error {
	return func(ctx context.Context, now time.Time) error {
		count, err := run(ctx, now)
		if count > 0 {
			logger.FromContext(ctx).Info("system job applied", logger.Op("jobs.run"), logger.String("job", name),
				logger.String("action", verb), logger.Int("count", count))
		}
		return err
	}
}
