package repository

import (
	"context"
	"errors"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"slices"
	"time"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	evaluationrepository "github.com/cog-forge/rolecue/api/internal/features/evaluation/repository"
	"github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/questiontext"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository takes the pool, not just DBTX, because generation commits several statements together.
type Repository struct {
	pool          *pgxpool.Pool
	queries       *Queries
	questionLimit int
	settings      bizsettings.Source
}

// Option configures a Repository.
type Option func(*Repository)

// WithQuestionLimit sets how many core questions one interview session asks, the limit the metric-coverage
// reads use. It must be the value the interview start uses (the default applies when it is not set or not
// positive).
func WithQuestionLimit(limit int) Option {
	return func(r *Repository) { r.questionLimit = evaluationdomain.ResolveQuestionLimit(limit) }
}

// WithSettingsSource makes the coverage checks use the live core question limit instead of the startup value.
func WithSettingsSource(source bizsettings.Source) Option {
	return func(r *Repository) { r.settings = source }
}

// limit is the core question limit the coverage checks use now.
func (r *Repository) limit(ctx context.Context) int {
	return bizsettings.CoreQuestions(ctx, r.settings, r.questionLimit)
}

func NewRepository(pool *pgxpool.Pool, options ...Option) *Repository {
	r := &Repository{pool: pool, queries: New(pool), questionLimit: evaluationdomain.DefaultQuestionLimit}
	for _, option := range options {
		option(r)
	}
	return r
}

// Coverage reports whether the posting's bank can cover every metric active under the posting's weights
// within the session question limit, by the shared rule of evaluation/domain (KAN-377). The caller has
// already checked the posting is the Recruiter's own.
func (r *Repository) Coverage(ctx context.Context, postingID uuid.UUID) (evaluationdomain.CoverageReport, error) {
	report, err := evaluationrepository.PostingCoverage(ctx, r.pool, postingID, r.limit(ctx))
	if err != nil {
		return evaluationdomain.CoverageReport{}, persistenceError(err)
	}
	return report, nil
}

// ActiveMetrics returns the metrics a generated bank must be able to cover: the posting's active metrics, or
// the whole catalog for a practice bank (postingID nil).
func (r *Repository) ActiveMetrics(ctx context.Context, postingID *uuid.UUID) ([]uuid.UUID, error) {
	ids, err := evaluationrepository.ActiveMetricIDs(ctx, r.pool, postingID)
	if err != nil {
		return nil, persistenceError(err)
	}
	return ids, nil
}

// ExistingCoverageBank returns the metric coverage entries of core questions currently stored for jdID.
func (r *Repository) ExistingCoverageBank(ctx context.Context, jdID uuid.UUID) ([]evaluationdomain.CoverageQuestion, error) {
	bank, err := evaluationrepository.CoverageBank(ctx, r.pool, jdID)
	if err != nil {
		return nil, persistenceError(err)
	}
	return bank, nil
}

// DifficultyGaps lists the posting's active metrics the bank covers without every difficulty step (KAN-412).
func (r *Repository) DifficultyGaps(ctx context.Context, postingID, jdID uuid.UUID) ([]domain.DifficultyGap, error) {
	rows, err := r.queries.ListMetricDifficulties(ctx, jdID)
	if err != nil {
		return nil, persistenceError(err)
	}
	active, err := r.ActiveMetrics(ctx, &postingID)
	if err != nil {
		return nil, err
	}
	metrics := make([]domain.MetricDifficulties, 0, len(rows))
	for _, row := range rows {
		metrics = append(metrics, domain.MetricDifficulties{MetricID: row.MetricID, MetricName: row.MetricName, Difficulties: row.Difficulties})
	}
	return domain.DifficultyGapsOf(metrics, active), nil
}

func timePtr(ts pgtype.Timestamptz) *time.Time {
	if !ts.Valid {
		return nil
	}
	t := ts.Time
	return &t
}

func (r *Repository) Posting(ctx context.Context, recruiterID, postingID uuid.UUID) (domain.Posting, error) {
	row, err := r.queries.GetRecruiterPosting(ctx, GetRecruiterPostingParams{ID: postingID, RecruiterID: recruiterID})
	if err != nil {
		return domain.Posting{}, persistenceError(err)
	}
	return domain.Posting{
		JDID:                row.JdID,
		LevelID:             row.LevelID,
		Status:              row.Status,
		ReviewSubmitted:     row.ReviewSubmitted,
		ReviewWithdrawnAt:   timePtr(row.ReviewWithdrawnAt),
		TargetQuestionCount: row.TargetQuestionCount,
	}, nil
}

func (r *Repository) CandidateOwnsJD(ctx context.Context, candidateID, jdID uuid.UUID) error {
	owns, err := r.queries.CandidateOwnsJD(ctx, CandidateOwnsJDParams{JdID: jdID, CandidateID: candidateID})
	if err != nil {
		return persistenceError(err)
	}
	if !owns {
		return apperror.New(apperror.CodeJDNotFound, "job description not found")
	}
	return nil
}

func (r *Repository) List(ctx context.Context, jdID uuid.UUID) ([]domain.CoreQuestion, error) {
	rows, err := r.queries.ListCoreQuestions(ctx, jdID)
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.CoreQuestion, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.CoreQuestion{ID: row.ID, Content: row.Content})
	}
	return out, nil
}

// ListBank is the Recruiter's view of a bank: each question with its grading setup. The interview runtime
// reads List instead, which never selects grading data.
func (r *Repository) ListBank(ctx context.Context, jdID, recruiterID uuid.UUID) ([]domain.BankQuestion, error) {
	return listBank(ctx, r.queries, jdID, recruiterID)
}

func listBank(ctx context.Context, q *Queries, jdID, recruiterID uuid.UUID) ([]domain.BankQuestion, error) {
	rows, err := q.ListBankQuestions(ctx, ListBankQuestionsParams{JdID: jdID, RecruiterID: recruiterID})
	if err != nil {
		return nil, persistenceError(err)
	}
	out := make([]domain.BankQuestion, 0, len(rows))
	hashesToCheck := make([]string, 0, len(rows))
	hashSet := make(map[string]struct{}, len(rows))
	for _, row := range rows {
		bq := domain.NewBankQuestion(row.ID, row.Content, row.Difficulty, row.RubricID,
			domain.RubricState{Active: row.RubricActive, Permitted: row.RubricPermitted}, row.ExpectedAnswer, row.AnswerReviewNeeded)
		bq.SourceBankQuestionID = row.SourceBankQuestionID
		bq.AdminComment = row.AdminComment
		if row.SourceBankQuestionID != nil {
			bq.SavedInBank = true
		} else if recruiterID != uuid.Nil {
			h := questiontext.NormalizedHash(row.Content)
			if _, seen := hashSet[h]; !seen {
				hashSet[h] = struct{}{}
				hashesToCheck = append(hashesToCheck, h)
			}
		}
		out = append(out, bq)
	}
	if recruiterID != uuid.Nil && len(hashesToCheck) > 0 {
		savedHashes, err := q.ListActiveBankHashesByOwner(ctx, ListActiveBankHashesByOwnerParams{
			OwnerID: recruiterID,
			Hashes:  hashesToCheck,
		})
		if err != nil {
			return nil, persistenceError(err)
		}
		matched := make(map[string]struct{}, len(savedHashes))
		for _, h := range savedHashes {
			matched[h] = struct{}{}
		}
		for i := range out {
			if !out[i].SavedInBank {
				if _, ok := matched[questiontext.NormalizedHash(out[i].Content)]; ok {
					out[i].SavedInBank = true
				}
			}
		}
	}
	return out, nil
}

func bankQuestion(ctx context.Context, q *Queries, recruiterID, id uuid.UUID) (domain.BankQuestion, error) {
	row, err := q.GetBankQuestion(ctx, GetBankQuestionParams{ID: id, RecruiterID: recruiterID})
	if err != nil {
		return domain.BankQuestion{}, persistenceError(err)
	}
	bq := domain.NewBankQuestion(row.ID, row.Content, row.Difficulty, row.RubricID,
		domain.RubricState{Active: row.RubricActive, Permitted: row.RubricPermitted}, row.ExpectedAnswer, row.AnswerReviewNeeded)
	bq.SourceBankQuestionID = row.SourceBankQuestionID
	bq.AdminComment = row.AdminComment
	if row.SourceBankQuestionID != nil {
		bq.SavedInBank = true
	} else if recruiterID != uuid.Nil {
		savedHashes, err := q.ListActiveBankHashesByOwner(ctx, ListActiveBankHashesByOwnerParams{
			OwnerID: recruiterID,
			Hashes:  []string{questiontext.NormalizedHash(row.Content)},
		})
		if err != nil {
			return domain.BankQuestion{}, persistenceError(err)
		}
		bq.SavedInBank = len(savedHashes) > 0
	}
	return bq, nil
}

// RubricCatalog returns the rubrics a generation for this Recruiter may choose from, capped at
// domain.MaxPromptRubrics, with their criteria. Whether a rubric is offered is decided in SQL: an active
// system template or the Recruiter's own active rubric, never someone else's private rubric.
func (r *Repository) RubricCatalog(ctx context.Context, recruiterID uuid.UUID) ([]domain.RubricOption, error) {
	rows, err := r.queries.ListGenerationRubrics(ctx, ListGenerationRubricsParams{RecruiterID: recruiterID, PageLimit: domain.MaxPromptRubrics})
	if err != nil {
		return nil, persistenceError(err)
	}
	options := make([]domain.RubricOption, 0, len(rows))
	ids := make([]uuid.UUID, 0, len(rows))
	index := make(map[uuid.UUID]int, len(rows))
	for _, row := range rows {
		index[row.ID] = len(options)
		ids = append(ids, row.ID)
		options = append(options, domain.RubricOption{ID: row.ID, Name: row.Name, Description: row.Description, QuestionType: row.QuestionType})
	}
	if len(ids) == 0 {
		return options, nil
	}
	criteria, err := r.queries.ListGenerationRubricCriteria(ctx, ids)
	if err != nil {
		return nil, persistenceError(err)
	}
	for _, row := range criteria {
		option := &options[index[row.RubricID]]
		option.Criteria = append(option.Criteria, domain.RubricOptionCriterion{Name: row.Name, Metric: row.MetricName, MaxPoints: row.MaxPoints, MetricID: row.MetricID})
	}
	return options, nil
}

func (r *Repository) GenerationInput(ctx context.Context, jdID uuid.UUID) (domain.GenerationInput, error) {
	rows, err := r.queries.ListRequirementsForJD(ctx, jdID)
	if err != nil {
		return domain.GenerationInput{}, persistenceError(err)
	}
	jd, err := r.queries.GetJDGenerationContext(ctx, jdID)
	if err != nil {
		return domain.GenerationInput{}, persistenceError(err)
	}
	in := domain.GenerationInput{
		Seniority:    domain.SeniorityLevel{Name: jd.LevelName, Description: jd.LevelDescription},
		Requirements: make([]domain.ConfirmedRequirement, 0, len(rows)),
	}
	for _, row := range rows {
		in.Requirements = append(in.Requirements, domain.ConfirmedRequirement{
			Name: row.Name, Target: row.Target, Type: row.Type, EvidenceText: row.EvidenceText})
	}
	if jd.RefinementNote != nil {
		in.RefinementNote = *jd.RefinementNote
	}
	return in, nil
}

// Add, Update and Delete lock the posting row before they touch the bank, the same lock SaveForPosting
// takes. Admin approval updates that row too, so an edit and an approval run one after the other: an
// edit that wins makes the approval recheck review_submitted and the bank, and an approval that wins
// makes the edit see a posting that is no longer editable (KAN-211). When the guarded statement
// affects no row, a cheap follow-up query tells "not found" from "locked".
// refuseDuplicate stops a posting from holding the same question twice. The comparison ignores case,
// spacing and punctuation (questiontext.Canonicalize). exceptID skips the question being edited.
func refuseDuplicate(ctx context.Context, q *Queries, jdID uuid.UUID, exceptID *uuid.UUID, content string) error {
	rows, err := q.ListCoreQuestionContents(ctx, jdID)
	if err != nil {
		return persistenceError(err)
	}
	want := questiontext.NormalizedHash(content)
	for _, row := range rows {
		if exceptID != nil && row.ID == *exceptID {
			continue
		}
		if questiontext.NormalizedHash(row.Content) == want {
			return apperror.New(apperror.CodeCoreQuestionDuplicate, "this posting already has a question with the same text")
		}
	}
	return nil
}

func (r *Repository) Add(ctx context.Context, recruiterID, postingID uuid.UUID, content string) (domain.BankQuestion, error) {
	var added domain.BankQuestion
	err := r.withEditablePosting(ctx, recruiterID, postingID, false, func(q *Queries, jdID uuid.UUID) error {
		count, err := q.CountCoreQuestions(ctx, jdID)
		if err != nil {
			return persistenceError(err)
		}
		if count >= domain.MaxQuestionBankSize {
			return errBankLimitReached
		}
		if err := refuseDuplicate(ctx, q, jdID, nil, content); err != nil {
			return err
		}
		row, err := q.AddCoreQuestion(ctx, AddCoreQuestionParams{Content: content, PostingID: postingID, RecruiterID: recruiterID})
		if errors.Is(err, pgx.ErrNoRows) {
			return r.postingRefusal(ctx, q, recruiterID, postingID, false)
		}
		if err != nil {
			return persistenceError(err)
		}
		if err := q.WithdrawSubmission(ctx, postingID); err != nil {
			return persistenceError(err)
		}
		added, err = bankQuestion(ctx, q, recruiterID, row.ID)
		return err
	})
	return added, err
}

func (r *Repository) Update(ctx context.Context, recruiterID, postingID, questionID uuid.UUID, content string) (domain.BankQuestion, error) {
	return r.WriteQuestion(ctx, recruiterID, postingID, &questionID, domain.QuestionPatch{Content: &content})
}

func equalValue[T comparable](a, b *T) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

func usableRubric(ctx context.Context, q *Queries, recruiterID uuid.UUID, id *uuid.UUID) error {
	if id == nil {
		return nil
	}
	ids, err := q.LockUsableRubrics(ctx, LockUsableRubricsParams{RubricIds: []uuid.UUID{*id}, RecruiterID: recruiterID})
	if err != nil {
		return persistenceError(err)
	}
	if len(ids) != 1 {
		return apperror.New(apperror.CodeRubricNotFound, "rubric not available")
	}
	return nil
}

// WriteQuestion takes the same posting lock as submit and approval, before validating or changing rows.
func (r *Repository) WriteQuestion(ctx context.Context, recruiterID, postingID uuid.UUID, questionID *uuid.UUID, patch domain.QuestionPatch) (domain.BankQuestion, error) {
	var saved domain.BankQuestion
	err := r.withEditablePosting(ctx, recruiterID, postingID, questionID != nil, func(q *Queries, jdID uuid.UUID) error {
		if err := usableRubric(ctx, q, recruiterID, patch.RubricID); patch.SetRubric && err != nil {
			return err
		}
		id := questionID
		if id == nil {
			if patch.Content == nil {
				return apperror.New(apperror.CodeValidation, "content is required")
			}
			count, err := q.CountCoreQuestions(ctx, jdID)
			if err != nil {
				return persistenceError(err)
			}
			if count >= domain.MaxQuestionBankSize {
				return errBankLimitReached
			}
			if err := refuseDuplicate(ctx, q, jdID, nil, *patch.Content); err != nil {
				return err
			}
			row, err := q.AddCoreQuestion(ctx, AddCoreQuestionParams{Content: *patch.Content, PostingID: postingID, RecruiterID: recruiterID})
			if errors.Is(err, pgx.ErrNoRows) {
				return r.postingRefusal(ctx, q, recruiterID, postingID, false)
			}
			if err != nil {
				return persistenceError(err)
			}
			id = &row.ID
		}
		var err error
		saved, err = r.writeLockedQuestion(ctx, q, recruiterID, postingID, jdID, *id, patch)
		if err != nil {
			return err
		}
		if questionID == nil {
			return persistenceError(q.WithdrawSubmission(ctx, postingID))
		}
		return nil
	})
	return saved, err
}

func (r *Repository) writeLockedQuestion(ctx context.Context, q *Queries, recruiterID, postingID, jdID, id uuid.UUID, patch domain.QuestionPatch) (domain.BankQuestion, error) {
	if _, err := q.LockQuestionForEdit(ctx, LockQuestionForEditParams{ID: id, PostingID: postingID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.BankQuestion{}, apperror.New(apperror.CodeCoreQuestionNotFound, "question not found")
		}
		return domain.BankQuestion{}, persistenceError(err)
	}
	before, err := bankQuestion(ctx, q, recruiterID, id)
	if err != nil {
		return domain.BankQuestion{}, err
	}
	if patch.PreviousRevision != "" && patch.PreviousRevision != before.Revision {
		return domain.BankQuestion{}, apperror.New(apperror.CodeQuestionStale, "question changed; reload before reapplying your draft")
	}
	after := before
	if patch.Content != nil {
		after.Content = *patch.Content
	}
	if patch.SetRubric {
		after.RubricID = patch.RubricID
	}
	if patch.SetExpectedAnswer {
		after.ExpectedAnswer = patch.ExpectedAnswer
	}
	if patch.Difficulty != nil {
		after.Difficulty = *patch.Difficulty
	}
	if !equalValue(before.RubricID, after.RubricID) && !patch.SetExpectedAnswer {
		return domain.BankQuestion{}, apperror.New(apperror.CodeExpectedAnswerReviewRequired, "review the expected answer or explicitly clear it when changing the rubric")
	}
	waiting := slices.Contains(before.GradingIssues, domain.IssueAnswerReview)
	gradingChanged := before.Difficulty != after.Difficulty || !equalValue(before.RubricID, after.RubricID)
	needsReview := domain.AnswerNeedsReview(waiting, before.Content != after.Content, gradingChanged, patch.SetExpectedAnswer, before.ExpectedAnswer, after.ExpectedAnswer)
	if before.Content == after.Content && before.Difficulty == after.Difficulty && equalValue(before.RubricID, after.RubricID) && equalValue(before.ExpectedAnswer, after.ExpectedAnswer) && waiting == needsReview {
		return before, nil
	}
	inUse, err := q.QuestionInUse(ctx, id)
	if err != nil {
		return domain.BankQuestion{}, persistenceError(err)
	}
	if inUse {
		return domain.BankQuestion{}, apperror.New(apperror.CodeCoreQuestionInUse, "question has been used in an interview")
	}
	clearSourceLink := patch.Content != nil && questiontext.NormalizedHash(before.Content) != questiontext.NormalizedHash(after.Content)
	if clearSourceLink {
		if err := refuseDuplicate(ctx, q, jdID, &id, after.Content); err != nil {
			return domain.BankQuestion{}, err
		}
	}
	if err := q.WriteQuestionGrading(ctx, WriteQuestionGradingParams{
		ID: id, Content: after.Content, Difficulty: after.Difficulty, RubricID: after.RubricID, ExpectedAnswer: after.ExpectedAnswer,
		ClearSourceBankLink: clearSourceLink, AnswerReviewNeeded: needsReview,
	}); err != nil {
		return domain.BankQuestion{}, persistenceError(err)
	}
	if err := q.WithdrawSubmission(ctx, postingID); err != nil {
		return domain.BankQuestion{}, persistenceError(err)
	}
	return bankQuestion(ctx, q, recruiterID, id)
}

// ApplyRubric is atomic. Only changed bindings clear the answer; a repeat assignment is a no-op.
func (r *Repository) ApplyRubric(ctx context.Context, recruiterID, postingID uuid.UUID, request domain.BulkRubricRequest) ([]domain.BankQuestion, error) {
	saved := make([]domain.BankQuestion, 0, len(request.QuestionIDs))
	err := r.withEditablePosting(ctx, recruiterID, postingID, true, func(q *Queries, jdID uuid.UUID) error {
		if err := usableRubric(ctx, q, recruiterID, &request.RubricID); err != nil {
			return err
		}
		for _, id := range request.QuestionIDs {
			// Membership is checked by writeLockedQuestion before any field is returned.
			patch := domain.QuestionPatch{SetRubric: true, RubricID: &request.RubricID, PreviousRevision: request.PreviousRevisions[id]}
			if _, err := q.LockQuestionForEdit(ctx, LockQuestionForEditParams{ID: id, PostingID: postingID}); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return apperror.New(apperror.CodeCoreQuestionNotFound, "question not found")
				}
				return persistenceError(err)
			}
			before, err := bankQuestion(ctx, q, recruiterID, id)
			if err != nil {
				return err
			}
			patch.SetExpectedAnswer = !equalValue(before.RubricID, &request.RubricID)
			updated, err := r.writeLockedQuestion(ctx, q, recruiterID, postingID, jdID, id, patch)
			if err != nil {
				return err
			}
			saved = append(saved, updated)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return saved, nil
}

// Delete withdraws the posting from the Admin queue, like any other change to the bank.
func (r *Repository) Delete(ctx context.Context, recruiterID, postingID, questionID uuid.UUID) error {
	return r.withEditablePosting(ctx, recruiterID, postingID, true, func(q *Queries, _ uuid.UUID) error {
		n, err := q.DeleteCoreQuestion(ctx, DeleteCoreQuestionParams{ID: questionID, PostingID: postingID, RecruiterID: recruiterID})
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && (pgErr.Code == "23503" || pgErr.Code == "23001") {
			return apperror.Wrap(apperror.CodeCoreQuestionInUse, "this question was used in an interview and cannot be deleted", err)
		}
		if err != nil {
			return persistenceError(err)
		}
		if n == 0 {
			return r.postingRefusal(ctx, q, recruiterID, postingID, true)
		}
		return persistenceError(q.WithdrawSubmission(ctx, postingID))
	})
}

// withEditablePosting runs fn in a transaction that first locks the Recruiter's posting while it is
// still editable. A posting that is missing, foreign or no longer editable is refused before fn runs.
func (r *Repository) withEditablePosting(ctx context.Context, recruiterID, postingID uuid.UUID, questionMissing bool, fn func(*Queries, uuid.UUID) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		jdID, err := q.LockEditablePosting(ctx, LockEditablePostingParams{ID: postingID, RecruiterID: recruiterID})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return r.postingRefusal(ctx, q, recruiterID, postingID, questionMissing)
			}
			return persistenceError(err)
		}
		return fn(q, jdID)
	})
}

// ImportFromBank snapshots ready items from the Recruiter's private Question Bank into an editable posting.
// Strictly obeys the Global Lock Hierarchy:
// 1. LockEditablePosting -> 3. LockUsableRubrics (ORDER BY id FOR SHARE) -> 4. LockImportBankQuestions (ORDER BY id FOR NO KEY UPDATE) -> 5. core_questions.
func (r *Repository) ImportFromBank(ctx context.Context, recruiterID, postingID uuid.UUID, questionIDs []uuid.UUID) (domain.ImportFromBankResult, error) {
	var result domain.ImportFromBankResult
	err := r.withEditablePosting(ctx, recruiterID, postingID, false, func(q *Queries, jdID uuid.UUID) error {
		// Deduplicate requested IDs preserving order.
		uniqueIDs := make([]uuid.UUID, 0, len(questionIDs))
		seenReq := make(map[uuid.UUID]struct{}, len(questionIDs))
		for _, id := range questionIDs {
			if _, ok := seenReq[id]; !ok {
				seenReq[id] = struct{}{}
				uniqueIDs = append(uniqueIDs, id)
			}
		}

		// Step 3: Lock referenced rubrics FOR SHARE before locking reusable_questions.
		rubricIDs, err := q.ListBankRubricIDsForImport(ctx, ListBankRubricIDsForImportParams{
			OwnerID: recruiterID,
			Ids:     uniqueIDs,
		})
		if err != nil {
			return persistenceError(err)
		}
		lockedRubricSet := make(map[uuid.UUID]struct{}, len(rubricIDs))
		if len(rubricIDs) > 0 {
			usableIDs := make([]uuid.UUID, 0, len(rubricIDs))
			for _, id := range rubricIDs {
				if id != nil {
					usableIDs = append(usableIDs, *id)
				}
			}
			if len(usableIDs) > 0 {
				locked, err := q.LockUsableRubrics(ctx, LockUsableRubricsParams{
					RubricIds:   usableIDs,
					RecruiterID: recruiterID,
				})
				if err != nil {
					return persistenceError(err)
				}
				for _, id := range locked {
					lockedRubricSet[id] = struct{}{}
				}
			}
		}

		// Step 4: Lock owned Bank rows in deterministic ID order FOR NO KEY UPDATE.
		bankRows, err := q.LockImportBankQuestions(ctx, LockImportBankQuestionsParams{
			OwnerID: recruiterID,
			Ids:     uniqueIDs,
		})
		if err != nil {
			return persistenceError(err)
		}
		byID := make(map[uuid.UUID]LockImportBankQuestionsRow, len(bankRows))
		for _, row := range bankRows {
			byID[row.ID] = row
		}

		existingRows, err := q.ListExistingCoreQuestionsForImport(ctx, jdID)
		if err != nil {
			return persistenceError(err)
		}
		if len(existingRows) >= domain.MaxQuestionBankSize {
			return errBankLimitReached
		}
		existingSourceIDs := make(map[uuid.UUID]struct{}, len(existingRows))
		existingHashes := make(map[string]struct{}, len(existingRows))
		for _, ex := range existingRows {
			if ex.SourceBankQuestionID != nil {
				existingSourceIDs[*ex.SourceBankQuestionID] = struct{}{}
			}
			existingHashes[questiontext.NormalizedHash(ex.Content)] = struct{}{}
		}

		contents := make([]string, 0, len(uniqueIDs))
		rubricStrs := make([]string, 0, len(uniqueIDs))
		answers := make([]string, 0, len(uniqueIDs))
		difficulties := make([]string, 0, len(uniqueIDs))
		sourceIDStrs := make([]string, 0, len(uniqueIDs))
		importedIDs := make([]uuid.UUID, 0, len(uniqueIDs))

		var skippedAlready, skippedNotReady int
		for _, reqID := range uniqueIDs {
			row, ok := byID[reqID]
			if !ok {
				skippedNotReady++
				continue
			}
			if _, dupSource := existingSourceIDs[row.ID]; dupSource {
				skippedAlready++
				continue
			}
			hash := questiontext.NormalizedHash(row.Content)
			if _, dupHash := existingHashes[hash]; dupHash {
				skippedAlready++
				continue
			}
			rubricOK := row.RubricID != nil && row.RubricUsable
			if rubricOK {
				_, rubricOK = lockedRubricSet[*row.RubricID]
			}
			answerOK := row.ExpectedAnswer != nil && domain.ExpectedAnswerValid(*row.ExpectedAnswer)
			if !row.IsActive || !rubricOK || !answerOK {
				skippedNotReady++
				continue
			}

			existingSourceIDs[row.ID] = struct{}{}
			existingHashes[hash] = struct{}{}
			contents = append(contents, row.Content)
			rubricStrs = append(rubricStrs, row.RubricID.String())
			answers = append(answers, *row.ExpectedAnswer)
			difficulties = append(difficulties, importedDifficulty(row.Difficulty))
			sourceIDStrs = append(sourceIDStrs, row.ID.String())
			importedIDs = append(importedIDs, row.ID)
		}

		if len(existingRows)+len(importedIDs) > domain.MaxQuestionBankSize {
			return errBankLimitReached
		}

		if len(importedIDs) > 0 {
			if err := q.InsertImportedCoreQuestions(ctx, InsertImportedCoreQuestionsParams{
				JdID:            jdID,
				Contents:        contents,
				RubricIds:       rubricStrs,
				ExpectedAnswers: answers,
				SourceBankIds:   sourceIDStrs,
				Difficulties:    difficulties,
			}); err != nil {
				return persistenceError(err)
			}
			if err := q.IncrementBankImportCounts(ctx, IncrementBankImportCountsParams{
				OwnerID: recruiterID,
				Ids:     importedIDs,
			}); err != nil {
				return persistenceError(err)
			}
			if err := q.WithdrawSubmission(ctx, postingID); err != nil {
				return persistenceError(err)
			}
		}

		bank, err := listBank(ctx, q, jdID, recruiterID)
		if err != nil {
			return err
		}
		postingRow, err := q.GetRecruiterPosting(ctx, GetRecruiterPostingParams{ID: postingID, RecruiterID: recruiterID})
		if err != nil {
			return persistenceError(err)
		}
		result = domain.ImportFromBankResult{
			Questions:               bank,
			Imported:                len(importedIDs),
			SkippedAlreadyInPosting: skippedAlready,
			SkippedNotReady:         skippedNotReady,
			ReviewSubmitted:         postingRow.ReviewSubmitted,
			ReviewWithdrawnAt:       timePtr(postingRow.ReviewWithdrawnAt),
		}
		return nil
	})
	if err != nil {
		return domain.ImportFromBankResult{}, err
	}
	return result, nil
}

// importedDifficulty is the step a Bank question is snapshotted with: its own, or medium when it has none.
func importedDifficulty(difficulty *string) string {
	if difficulty == nil {
		return domain.DifficultyMedium
	}
	return domain.DifficultyOrMedium(*difficulty)
}

// AppendForPosting appends AI-generated questions to an editable posting under the posting lock,
// re-running exact and near-duplicate checks against freshly locked DB rows and clamping TOCTOU
// overflow to 100 - existing (preferring questions that cover missing metrics) rather than wasting tokens.
func (r *Repository) AppendForPosting(ctx context.Context, recruiterID, postingID uuid.UUID, questions []domain.GeneratedQuestion, duplicateThreshold float64, missingMetrics map[uuid.UUID]struct{}, rubricMetrics map[uuid.UUID][]uuid.UUID) ([]domain.BankQuestion, error) {
	var saved []domain.BankQuestion
	err := r.withEditablePosting(ctx, recruiterID, postingID, false, func(q *Queries, jdID uuid.UUID) error {
		existingRows, err := q.ListExistingCoreQuestionsForImport(ctx, jdID)
		if err != nil {
			return persistenceError(err)
		}
		if len(existingRows) >= domain.MaxQuestionBankSize {
			return errBankLimitReached
		}

		seenHashes := make(map[string]struct{}, len(existingRows)+len(questions))
		keptTokens := make([]map[string]struct{}, 0, len(existingRows)+len(questions))
		for _, ex := range existingRows {
			seenHashes[questiontext.NormalizedHash(ex.Content)] = struct{}{}
			keptTokens = append(keptTokens, questiontext.Tokens(ex.Content))
		}

		threshold := duplicateThreshold
		if threshold <= 0 {
			threshold = domain.DefaultDuplicateThreshold
		}
		deduped := make([]domain.GeneratedQuestion, 0, len(questions))
		for _, candidate := range questions {
			h := questiontext.NormalizedHash(candidate.Content)
			if _, dup := seenHashes[h]; dup {
				continue
			}
			tokens := questiontext.Tokens(candidate.Content)
			isNear := false
			for _, other := range keptTokens {
				if ok, _ := questiontext.NearDuplicate(tokens, other, threshold); ok {
					isNear = true
					break
				}
			}
			if isNear {
				continue
			}
			seenHashes[h] = struct{}{}
			keptTokens = append(keptTokens, tokens)
			deduped = append(deduped, candidate)
		}

		remaining := domain.MaxQuestionBankSize - len(existingRows)
		if len(deduped) > remaining {
			// Prefer questions whose rubric covers currently missing metrics before keeping the rest.
			priority := make([]domain.GeneratedQuestion, 0, remaining)
			rest := make([]domain.GeneratedQuestion, 0, len(deduped))
			for _, item := range deduped {
				coversMissing := false
				if item.RubricID != nil && len(missingMetrics) > 0 {
					for _, mID := range rubricMetrics[*item.RubricID] {
						if _, miss := missingMetrics[mID]; miss {
							coversMissing = true
							break
						}
					}
				}
				if coversMissing {
					priority = append(priority, item)
				} else {
					rest = append(rest, item)
				}
			}
			combined := append(priority, rest...)
			deduped = combined[:remaining]
		}

		if len(deduped) > 0 {
			if _, err := insertGraded(ctx, q, jdID, recruiterID, deduped); err != nil {
				return err
			}
			if err := q.WithdrawSubmission(ctx, postingID); err != nil {
				return persistenceError(err)
			}
		}
		saved, err = listBank(ctx, q, jdID, recruiterID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return saved, nil
}

// SaveForPosting stores a freshly generated bank. Locking the posting row serializes concurrent
// generate calls, so the second one sees the first one's questions and fails with "exists".
func (r *Repository) SaveForPosting(ctx context.Context, recruiterID, postingID uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.BankQuestion, error) {
	var saved []domain.BankQuestion
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		jdID, err := q.LockEditablePosting(ctx, LockEditablePostingParams{ID: postingID, RecruiterID: recruiterID})
		if errors.Is(err, pgx.ErrNoRows) {
			return r.postingRefusal(ctx, q, recruiterID, postingID, false)
		}
		if err != nil {
			return persistenceError(err)
		}
		saved, err = insertGradedIfEmpty(ctx, q, jdID, recruiterID, questions)
		return err
	})
	if err != nil {
		return nil, err
	}
	return saved, nil
}

// insertGradedIfEmpty stores the questions with their rubric and expected answer. A rubric that is no longer
// usable by the Recruiter (archived or removed since generation started) is stored as no rubric, so the
// question shows as needing grading configuration instead of pointing at a rubric nobody may assign.
func insertGradedIfEmpty(ctx context.Context, q *Queries, jdID, recruiterID uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.BankQuestion, error) {
	count, err := q.CountCoreQuestions(ctx, jdID)
	if err != nil {
		return nil, persistenceError(err)
	}
	if count > 0 {
		return nil, apperror.New(apperror.CodeQuestionBankExists, "this job description already has a question bank")
	}
	return insertGraded(ctx, q, jdID, recruiterID, questions)
}

// insertGraded writes the questions of an empty bank. The caller has checked that it is empty.
func insertGraded(ctx context.Context, q *Queries, jdID, recruiterID uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.BankQuestion, error) {
	itemIDs := make([]string, 0, len(questions))
	contents := make([]string, 0, len(questions))
	rubricIDs := make([]string, 0, len(questions))
	answers := make([]string, 0, len(questions))
	difficulties := make([]string, 0, len(questions))
	chosen := make([]uuid.UUID, 0, len(questions))
	for _, question := range questions {
		contents = append(contents, question.Content)
		rubricID, answer := "", ""
		if question.RubricID != nil {
			rubricID = question.RubricID.String()
			chosen = append(chosen, *question.RubricID)
		}
		if question.ExpectedAnswer != nil {
			answer = *question.ExpectedAnswer
		}
		rubricIDs = append(rubricIDs, rubricID)
		answers = append(answers, answer)
		difficulties = append(difficulties, question.Difficulty)
		itemID := ""
		if question.TopicID != nil {
			itemID = question.TopicID.String()
		}
		itemIDs = append(itemIDs, itemID)
	}
	if len(chosen) > 0 {
		if _, err := q.LockUsableRubrics(ctx, LockUsableRubricsParams{RubricIds: chosen, RecruiterID: recruiterID}); err != nil {
			return nil, persistenceError(err)
		}
	}
	if _, err := q.InsertGradedCoreQuestions(ctx, InsertGradedCoreQuestionsParams{
		JdID: jdID, Contents: contents, RubricIds: rubricIDs, RecruiterID: recruiterID, ExpectedAnswers: answers, ItemIds: itemIDs, Difficulties: difficulties}); err != nil {
		return nil, persistenceError(err)
	}
	return listBank(ctx, q, jdID, recruiterID)
}

// SaveForPractice does the same for a Candidate's own practice JD. The questions keep their rubric (active
// system templates only: uuid.Nil owns no rubric) and expected answer, which are never returned to the
// Candidate.
func (r *Repository) SaveForPractice(ctx context.Context, candidateID, jdID uuid.UUID, questions []domain.GeneratedQuestion) ([]domain.CoreQuestion, error) {
	var saved []domain.CoreQuestion
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		locked, err := q.LockCandidateRoleProfile(ctx, LockCandidateRoleProfileParams{JdID: jdID, CandidateID: candidateID})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperror.New(apperror.CodeJDNotFound, "job description not found")
		}
		if err != nil {
			return persistenceError(err)
		}
		graded, err := insertGradedIfEmpty(ctx, q, locked, uuid.Nil, questions)
		if err != nil {
			return err
		}
		saved = make([]domain.CoreQuestion, 0, len(graded))
		for _, question := range graded {
			saved = append(saved, domain.CoreQuestion{ID: question.ID, Content: question.Content})
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return saved, nil
}

// ReplacePracticeBank swaps the practice bank of a profile's job description for the given questions inside the
// caller's transaction, which also publishes the Roadmap topics the questions are mapped to (KAN-344). The old
// bank is deleted only after the new one is valid and in the same transaction, so a failure anywhere leaves
// the old bank intact. The caller holds the practice start lock of the profile, so no session can start
// between the check below and the commit; a profile that already has an interview keeps its bank
// (ErrBankInUse).
func (r *Repository) ReplacePracticeBank(ctx context.Context, tx pgx.Tx, jdID uuid.UUID, questions []domain.GeneratedQuestion) error {
	q := r.queries.WithTx(tx)
	used, err := q.JDHasPracticeInterviews(ctx, jdID)
	if err != nil {
		return persistenceError(err)
	}
	if used {
		return domain.ErrBankInUse
	}
	if err = q.DeleteJDCoreQuestions(ctx, jdID); err != nil {
		return persistenceError(err)
	}
	// Practice rubrics are the active system templates only: uuid.Nil owns no rubric.
	_, err = insertGraded(ctx, q, jdID, uuid.Nil, questions)
	return err
}

// AppendTopicQuestions adds questions to the practice bank of one Roadmap topic inside the caller's transaction,
// which holds the profile's practice start lock (KAN-347 top-up). It changes nothing that exists: no stored
// question, rubric binding or topic mapping is touched. When the topic already has total questions or more (a
// concurrent top-up got there first) nothing is written and false is returned. A topic that was replaced by a
// regeneration since the draft is a conflict, not a foreign key error.
func (r *Repository) AppendTopicQuestions(ctx context.Context, tx pgx.Tx, jdID, topicID uuid.UUID, total int, questions []domain.GeneratedQuestion) (bool, error) {
	q := r.queries.WithTx(tx)
	have, err := q.CountTopicCoreQuestions(ctx, CountTopicCoreQuestionsParams{JdID: jdID, RoadmapItemID: &topicID})
	if err != nil {
		return false, persistenceError(err)
	}
	if int(have) >= total {
		return false, nil
	}
	if _, err = insertGraded(ctx, q, jdID, uuid.Nil, questions); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && (pgErr.Code == "23503" || pgErr.Code == "23514") {
			return false, apperror.New(apperror.CodeRoadmapGenerating, "The learning roadmap changed while the questions were being prepared.")
		}
		return false, err
	}
	return true, nil
}

// postingRefusal explains why a guarded statement affected no row. questionMissing is true for
// per-question statements: an editable posting then means the question itself does not exist.
// Otherwise it was Add, which found no generated bank to extend.
func (r *Repository) postingRefusal(ctx context.Context, q *Queries, recruiterID, postingID uuid.UUID, questionMissing bool) error {
	row, err := q.GetRecruiterPosting(ctx, GetRecruiterPostingParams{ID: postingID, RecruiterID: recruiterID})
	if err != nil {
		return persistenceError(err)
	}
	if !(domain.Posting{Status: row.Status}).Editable() {
		return errBankLocked
	}
	if questionMissing {
		return apperror.New(apperror.CodeCoreQuestionNotFound, "question not found")
	}
	return errBankLocked
}

var (
	errBankLocked       = apperror.New(apperror.CodeQuestionBankLocked, "the question bank can only be changed while the job posting is pending or rejected")
	errBankLimitReached = apperror.New(apperror.CodeQuestionBankLimitReached, "a job posting can have at most 100 interview questions")
)

func persistenceError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.Wrap(apperror.CodeJobPostingNotFound, "job posting not found", err)
	}
	return apperror.Wrap(apperror.CodeInternal, "question bank persistence failed", err)
}
