package repository

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/admin/businesssettings/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository stores the append-only versions of the business settings.
type Repository struct {
	pool    *pgxpool.Pool
	queries *Queries
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, queries: New(pool)}
}

// Current returns the highest version, or false when nothing was saved yet.
func (r *Repository) Current(ctx context.Context) (domain.Stored, bool, error) {
	row, err := r.queries.GetCurrentBusinessSettings(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Stored{}, false, nil
	}
	if err != nil {
		return domain.Stored{}, false, persistenceError(err)
	}
	return domain.Stored{
		ID: row.ID, Version: row.Version, UpdatedBy: row.UpdatedBy, UpdatedByName: row.UpdatedByName, UpdatedAt: row.CreatedAt.Time,
		Values: bizsettings.Values{
			PracticePriceCoins: row.PracticePriceCoins, InventorySlotPriceCoins: row.InventorySlotPriceCoins,
			InterviewSlotPriceCoins:  row.InterviewSlotPriceCoins,
			MarketplaceMinPriceCoins: row.MarketplaceMinPriceCoins, MarketplaceMaxPriceCoins: row.MarketplaceMaxPriceCoins,
			CoreQuestions: row.CoreQuestions, FollowUpsPerQuestion: row.FollowUpsPerQuestion,
			QuestionBankSize: row.QuestionBankSize, MinQuestionsPerTopic: row.MinQuestionsPerTopic,
			AbandonedSessionMinutes: row.AbandonedSessionMinutes, StaleRecordingGraceMinutes: row.StaleRecordingGraceMinutes,
			ReusableQuestionBankLimit: row.ReusableQuestionBankLimit, MaxActiveJobPostings: row.MaxActiveJobPostings,
			DailyAIActionsLimit: row.DailyAiActionsLimit, AdaptiveInterview: row.AdaptiveInterview,
			VoiceInterrupt:            row.VoiceInterruptEnabled,
			ClarificationsPerQuestion: row.ClarificationsPerQuestion, ClarificationsPerSession: row.ClarificationsPerSession,
		},
	}, true, nil
}

// Load is Current in the shape of a bizsettings.Loader, for the cached source.
func (r *Repository) Load(ctx context.Context) (bizsettings.Values, bool, error) {
	stored, found, err := r.Current(ctx)
	return stored.Values, found, err
}

// Save appends a version after expectedVersion. Saves are serialised by a transaction-scoped lock, so the
// version read under it is the one the insert follows; a different current version is a conflict and writes
// nothing. The first save expects version 0.
func (r *Repository) Save(ctx context.Context, adminID uuid.UUID, expectedVersion int32, values bizsettings.Values) (domain.Stored, error) {
	var saved domain.Stored
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if err := q.LockBusinessSettingsSaves(ctx); err != nil {
			return err
		}
		current, err := q.CurrentBusinessSettingsVersion(ctx)
		if err != nil {
			return err
		}
		if current != expectedVersion {
			return conflict()
		}
		row, err := q.InsertBusinessSettings(ctx, InsertBusinessSettingsParams{
			Version: current + 1, PracticePriceCoins: values.PracticePriceCoins, InventorySlotPriceCoins: values.InventorySlotPriceCoins,
			InterviewSlotPriceCoins:  values.InterviewSlotPriceCoins,
			MarketplaceMinPriceCoins: values.MarketplaceMinPriceCoins, MarketplaceMaxPriceCoins: values.MarketplaceMaxPriceCoins,
			CoreQuestions: values.CoreQuestions, FollowUpsPerQuestion: values.FollowUpsPerQuestion,
			QuestionBankSize: values.QuestionBankSize, MinQuestionsPerTopic: values.MinQuestionsPerTopic,
			AbandonedSessionMinutes: values.AbandonedSessionMinutes, StaleRecordingGraceMinutes: values.StaleRecordingGraceMinutes,
			ReusableQuestionBankLimit: values.ReusableQuestionBankLimit, MaxActiveJobPostings: values.MaxActiveJobPostings,
			DailyAiActionsLimit: values.DailyAIActionsLimit, AdaptiveInterview: values.AdaptiveInterview,
			VoiceInterruptEnabled:     values.VoiceInterrupt,
			ClarificationsPerQuestion: values.ClarificationsPerQuestion, ClarificationsPerSession: values.ClarificationsPerSession,
			UpdatedBy: adminID,
		})
		if err != nil {
			return err
		}
		name, err := q.GetBusinessSettingsAuthorName(ctx, adminID)
		if err != nil {
			return err
		}
		saved = domain.Stored{ID: row.ID, Version: row.Version, UpdatedBy: row.UpdatedBy, UpdatedByName: name, UpdatedAt: row.CreatedAt.Time, Values: values}
		return nil
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			// The unique version index is the backstop of the lock: a concurrent save won.
			return domain.Stored{}, conflict()
		}
		return domain.Stored{}, persistenceError(err)
	}
	return saved, nil
}

func conflict() error {
	return apperror.New(apperror.CodeBusinessSettingsVersionConflict, "the business settings changed since they were loaded; reload and try again")
}

func persistenceError(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	return apperror.Wrap(apperror.CodeInternal, "business settings persistence failed", err)
}
