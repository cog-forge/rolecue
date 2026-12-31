package repository

import (
	"context"
	"errors"
	"github.com/cog-forge/rolecue/api/internal/pkg/bizsettings"
	"strings"
	"time"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	evaluationrepository "github.com/cog-forge/rolecue/api/internal/features/evaluation/repository"
	"github.com/cog-forge/rolecue/api/internal/features/jobposting/domain"
	qbdomain "github.com/cog-forge/rolecue/api/internal/features/questionbank/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/uploadgrant"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository stores a Job Posting across job_descriptions, requirements and job_postings.
// Writes touch several tables, so they run in one transaction.
type Repository struct {
	pool          *pgxpool.Pool
	queries       *Queries
	questionLimit int
	settings      bizsettings.Source
}

// Option configures a Repository.
type Option func(*Repository)

// WithQuestionLimit sets the fallback question limit used by submission metric-coverage checks when the
// posting's bank is empty. Non-empty recruitment banks deliver all stored core questions (len(bank)).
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

// RecordUpload binds a newly stored JD PDF key to the Recruiter who uploaded it.
func (r *Repository) RecordUpload(ctx context.Context, recruiterID, key uuid.UUID) error {
	return persistenceError(uploadgrant.Record(ctx, r.pool, recruiterID, key, uploadgrant.PurposeJobPostingPDF))
}

type quotaQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// postingQuota reads the active posting count and the effective limit
// (per-user override, then live business settings, then 20).
func postingQuota(ctx context.Context, db quotaQuerier, recruiterID uuid.UUID) (domain.Quota, error) {
	var quota domain.Quota
	if err := db.QueryRow(ctx, `
		SELECT
			(SELECT count(*)::bigint FROM public.job_postings WHERE recruiter_id = $1 AND status <> 'closed'),
			COALESCE(
				(SELECT max_active_job_postings FROM public.user_configs WHERE user_id = $1),
				(SELECT max_active_job_postings FROM public.business_settings ORDER BY version DESC LIMIT 1),
				20
			)::int
	`, recruiterID).Scan(&quota.Active, &quota.Limit); err != nil {
		return domain.Quota{}, persistenceError(err)
	}
	return quota, nil
}

// Quota is the Recruiter's posting allowance, for the screen that creates postings.
func (r *Repository) Quota(ctx context.Context, recruiterID uuid.UUID) (domain.Quota, error) {
	return postingQuota(ctx, r.pool, recruiterID)
}

// Delete removes a pending or rejected posting with its Job Description, requirements, question bank and
// evaluation weights, in foreign key order. It returns the storage key of the Job Description, empty when it
// had none, for the caller to remove once the rows are gone.
func (r *Repository) Delete(ctx context.Context, recruiterID, id uuid.UUID) (string, error) {
	var contentPath string
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		posting, err := q.LockPostingForDelete(ctx, LockPostingForDeleteParams{ID: id, RecruiterID: recruiterID})
		if err != nil {
			return err
		}
		status := domain.Status(posting.Status)
		if posting.Applied || (status != domain.StatusPending && status != domain.StatusRejected) {
			return domain.ErrNotDeletable
		}
		if err := q.DeletePostingMetrics(ctx, id); err != nil {
			return err
		}
		if err := q.DeletePosting(ctx, id); err != nil {
			return err
		}
		if err := q.DeletePostingCoreQuestions(ctx, posting.JdID); err != nil {
			return err
		}
		if err := q.DeletePostingRequirements(ctx, posting.JdID); err != nil {
			return err
		}
		path, err := q.DeletePostingJobDescription(ctx, posting.JdID)
		if err != nil {
			return err
		}
		if path != nil {
			contentPath = *path
		}
		return nil
	})
	if err != nil {
		return "", persistenceError(err)
	}
	return contentPath, nil
}

// Create has no posting limit: a Recruiter may hold as many postings as they like. It returns the stored posting built inside the transaction, so a successful insert is never
// reported as a failure by a read after commit (a client retry would then create a duplicate).
func (r *Repository) Create(ctx context.Context, recruiterID uuid.UUID, input domain.NewPosting) (domain.Record, error) {
	var record domain.Record
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		avatar, voice, err := checkReferences(ctx, q, recruiterID, &input.RequiredAvatarID, &input.RequiredVoiceID)
		if err != nil {
			return err
		}
		levelID, err := levelID(ctx, q, recruiterID, input.SeniorityLevel)
		if err != nil {
			return err
		}
		contentPath, err := consumeDocument(ctx, tx, recruiterID, input.ContentPath)
		if err != nil {
			return err
		}
		jdID, err := q.InsertJobDescription(ctx, InsertJobDescriptionParams{ContentPath: contentPath, RawText: &input.RawText, LevelID: levelID, RefinementNote: &input.RefinementNote})
		if err != nil {
			return err
		}
		if err := saveRequirements(ctx, q, jdID, input.Requirements); err != nil {
			return err
		}
		window := windowHours(input.InterviewWindowHours)
		row, err := q.InsertJobPosting(ctx, InsertJobPostingParams{
			JdID: jdID, RecruiterID: recruiterID, Title: input.Title, Location: input.Location,
			EmploymentType: input.EmploymentType, SalaryMin: input.SalaryMin, SalaryMax: input.SalaryMax,
			SalaryCurrency: input.SalaryCurrency, InterviewDuration: input.InterviewDuration, TargetQuestionCount: input.TargetQuestionCount,
			InterviewWindowHours: window,
			EarlyStopRun:         input.EarlyStopRun,
			RequiredAvatarID:     input.RequiredAvatarID,
			RequiredVoiceID:      input.RequiredVoiceID,
		})
		if err != nil {
			return err
		}
		record = domain.Record{ContentPath: input.ContentPath, StoredText: &input.RawText, JobPosting: domain.JobPosting{
			ID: row.ID, Title: input.Title, Status: domain.StatusPending, RejectRuleIDs: []string{}, SeniorityLevel: input.SeniorityLevel,
			Requirements: input.Requirements, RefinementNote: input.RefinementNote, Location: input.Location, EmploymentType: input.EmploymentType,
			SalaryMin: input.SalaryMin, SalaryMax: input.SalaryMax, SalaryCurrency: input.SalaryCurrency, InterviewDuration: input.InterviewDuration, InterviewWindowHours: window,
			TargetQuestionCount: input.TargetQuestionCount, EarlyStopRun: input.EarlyStopRun,
			RequiredAvatar: &domain.Ref{ID: input.RequiredAvatarID, Name: avatar},
			RequiredVoice:  &domain.Ref{ID: input.RequiredVoiceID, Name: voice}, CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
		}}
		return nil
	})
	if err != nil {
		return domain.Record{}, persistenceError(err)
	}
	return record, nil
}

// windowHours is the chosen interview window, or the default when none was chosen.
func windowHours(chosen *int32) int32 {
	if chosen == nil {
		return domain.DefaultInterviewWindowHours
	}
	return *chosen
}

func (r *Repository) List(ctx context.Context, recruiterID uuid.UUID, filter domain.ListFilter) ([]domain.Summary, int64, error) {
	// nil, not an empty array, so the query reads it as "every status".
	var statuses []string
	for _, status := range filter.Statuses {
		statuses = append(statuses, string(status))
	}
	rows, err := r.queries.ListOwnedPostings(ctx, ListOwnedPostingsParams{
		RecruiterID: recruiterID, Statuses: statuses, Search: filter.Search, Funded: filter.Funded, ReviewSubmitted: filter.ReviewSubmitted, Withdrawn: filter.Withdrawn, Sort: filter.Sort, PageLimit: filter.Limit, PageOffset: filter.Offset,
	})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	total, err := r.queries.CountOwnedPostings(ctx, CountOwnedPostingsParams{RecruiterID: recruiterID, Statuses: statuses, Search: filter.Search, Funded: filter.Funded, ReviewSubmitted: filter.ReviewSubmitted, Withdrawn: filter.Withdrawn})
	if err != nil {
		return nil, 0, persistenceError(err)
	}
	out := make([]domain.Summary, 0, len(rows))
	for _, row := range rows {
		out = append(out, domain.Summary{
			ID: row.ID, Title: row.Title, Status: domain.Status(row.Status), RejectReason: row.RejectReason,
			Location: row.Location, EmploymentType: row.EmploymentType, InterviewSlot: row.InterviewSlot,
			TargetQuestionCount: row.TargetQuestionCount,
			CreatedAt:           row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time, CoreQuestionCount: row.CoreQuestionCount,
			ReviewSubmitted: row.ReviewSubmitted, ReviewWithdrawnAt: timePtr(row.ReviewWithdrawnAt),
		})
	}
	return out, total, nil
}

func (r *Repository) Get(ctx context.Context, recruiterID, id uuid.UUID) (domain.Record, error) {
	row, err := r.queries.GetOwnedPosting(ctx, GetOwnedPostingParams{ID: id, RecruiterID: recruiterID})
	if err != nil {
		return domain.Record{}, persistenceError(err)
	}
	requirements, err := r.queries.ListRequirements(ctx, row.JdID)
	if err != nil {
		return domain.Record{}, persistenceError(err)
	}
	record := domain.Record{ContentPath: storedPath(row.ContentPath), StoredText: row.RawText, JobPosting: domain.JobPosting{
		ID: row.ID, Title: row.Title, Status: domain.Status(row.Status), RejectReason: row.RejectReason, RejectRuleIDs: append([]string{}, row.RejectRuleIds...),
		SeniorityLevel: domain.Level(row.LevelName), RefinementNote: row.RefinementNote, ReviewSubmitted: row.ReviewSubmitted,
		ReviewWithdrawnAt: timePtr(row.ReviewWithdrawnAt),
		Location:          row.Location, EmploymentType: row.EmploymentType,
		SalaryMin: row.SalaryMin, SalaryMax: row.SalaryMax, SalaryCurrency: row.SalaryCurrency, InterviewDuration: row.InterviewDuration,
		InterviewWindowHours: row.InterviewWindowHours,
		TargetQuestionCount:  row.TargetQuestionCount, EarlyStopRun: row.EarlyStopRun,
		InterviewSlot: row.InterviewSlot, RequiredAvatar: namedRef(row.RequiredAvatarID, row.AvatarName),
		RequiredVoice: namedRef(row.RequiredVoiceID, row.VoiceName), CoreQuestionCount: row.CoreQuestionCount,
		CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time, Requirements: make([]domain.PostingRequirement, 0, len(requirements)),
	}}
	for _, req := range requirements {
		record.Requirements = append(record.Requirements, domain.PostingRequirement{Name: req.Name, Target: req.Target, Type: domain.RequirementType(req.Type)})
	}
	return record, nil
}

// Questions lists the questions of the Recruiter's posting.
func (r *Repository) Questions(ctx context.Context, recruiterID, id uuid.UUID) ([]domain.PostingQuestion, error) {
	rows, err := r.queries.ListOwnedQuestions(ctx, ListOwnedQuestionsParams{ID: id, RecruiterID: recruiterID})
	if err != nil {
		return nil, persistenceError(err)
	}
	questions := make([]domain.PostingQuestion, 0, len(rows))
	for _, row := range rows {
		questions = append(questions, domain.PostingQuestion{ID: row.ID, Content: row.Content})
	}
	return questions, nil
}

// Update applies a validated patch to a pending or rejected posting. document, when set, is a
// replacement JD PDF and its text (rejected postings only). The row is locked first; the question
// count and current requirements are read by later statements, so they see whatever a concurrent
// question-bank save committed before the lock was granted.
func (r *Repository) Update(ctx context.Context, recruiterID, id uuid.UUID, patch domain.Edit, document *domain.NewDocument) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		current, err := q.LockOwnedPosting(ctx, LockOwnedPostingParams{ID: id, RecruiterID: recruiterID})
		if err != nil {
			return err
		}
		status := domain.Status(current.Status)
		if status != domain.StatusPending && status != domain.StatusRejected {
			return domain.ErrNotEditable
		}
		if document != nil && status != domain.StatusRejected {
			return domain.ErrTextLocked
		}
		if err := domain.CheckSalary(merged(patch.SalaryMin, current.SalaryMin), merged(patch.SalaryMax, current.SalaryMax)); err != nil {
			return err
		}
		// Resending the voice the posting already has is not a new selection, so it stays valid
		// even if an Admin has deactivated that voice since.
		if patch.RequiredVoiceID.Value != nil && *patch.RequiredVoiceID.Value == current.RequiredVoiceID {
			patch.RequiredVoiceID = domain.UUIDChange{}
		}
		if _, _, err := checkReferences(ctx, q, recruiterID, patch.RequiredAvatarID.Value, patch.RequiredVoiceID.Value); err != nil {
			return err
		}
		if err := dropUnchangedBankInputs(ctx, q, current.JdID, &patch); err != nil {
			return err
		}
		// The run must fit the interview as it stands: the bank, or the target before the bank exists. Lowering
		// the target below the run is refused the same way. Submission checks it again against the bank.
		if patch.EarlyStopRun.Present || patch.TargetQuestionCount.Present {
			run := merged(patch.EarlyStopRun, current.EarlyStopRun)
			if run != nil && *run != domain.EarlyStopDisabled {
				count, err := q.CountCoreQuestions(ctx, current.JdID)
				if err != nil {
					return err
				}
				target := merged(patch.TargetQuestionCount, current.TargetQuestionCount)
				if err := domain.CheckEarlyStopRun(run, domain.InterviewQuestionCount(count, target)); err != nil {
					return err
				}
			}
		}
		if patch.SeniorityLevel.Present || patch.Requirements.Present || patch.RefinementNote.Present || document != nil {
			if err := guardQuestionBank(ctx, q, current.JdID, status, patch); err != nil {
				return err
			}
		}
		if patch.SeniorityLevel.Present {
			level, err := levelID(ctx, q, recruiterID, domain.Level(*patch.SeniorityLevel.Value))
			if err != nil {
				return err
			}
			if err := q.UpdateJDLevel(ctx, UpdateJDLevelParams{ID: current.JdID, LevelID: level}); err != nil {
				return err
			}
		}
		if patch.Requirements.Present {
			if err := q.DeleteRequirements(ctx, current.JdID); err != nil {
				return err
			}
			if err := saveRequirements(ctx, q, current.JdID, *patch.Requirements.Value); err != nil {
				return err
			}
		}
		if patch.RefinementNote.Present {
			if err := q.UpdateJDRefinementNote(ctx, UpdateJDRefinementNoteParams{ID: current.JdID, RefinementNote: patch.RefinementNote.Value}); err != nil {
				return err
			}
		}
		if document != nil {
			contentPath, err := consumeDocument(ctx, tx, recruiterID, document.ContentPath)
			if err != nil {
				return err
			}
			if err := q.UpdateJDDocument(ctx, UpdateJDDocumentParams{ID: current.JdID, ContentPath: contentPath, RawText: &document.RawText}); err != nil {
				return err
			}
		}
		return q.UpdatePosting(ctx, updateParams(recruiterID, id, patch))
	})
	return persistenceError(err)
}

// Submit sends a prepared pending posting to the Admin queue. Resubmit does the same for a rejected
// posting and clears the rejection reason and its rules. Both need a salary and a non-empty question bank,
// and store policyVersion as the Job Posting Policy version accepted with this submission; repeating either
// once the posting is in the queue changes nothing.
func (r *Repository) Submit(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) error {
	_, err := r.SubmitChanged(ctx, recruiterID, id, policyVersion)
	return err
}

func (r *Repository) Resubmit(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) error {
	_, err := r.ResubmitChanged(ctx, recruiterID, id, policyVersion)
	return err
}

// SubmitChanged is Submit that also reports whether this call sent the posting to the Admin queue. Submitting a
// posting that is already in the queue succeeds and reports false.
func (r *Repository) SubmitChanged(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) (bool, error) {
	return r.submit(ctx, recruiterID, id, policyVersion, domain.StatusPending)
}

// ResubmitChanged is Resubmit that also reports whether this call sent the posting to the Admin queue.
func (r *Repository) ResubmitChanged(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string) (bool, error) {
	return r.submit(ctx, recruiterID, id, policyVersion, domain.StatusRejected)
}

// SubmissionNotice reads the posting and the Admin addresses the review email needs.
func (r *Repository) SubmissionNotice(ctx context.Context, id uuid.UUID) (domain.SubmissionNotice, error) {
	posting, err := r.queries.GetSubmissionContext(ctx, id)
	if err != nil {
		return domain.SubmissionNotice{}, persistenceError(err)
	}
	admins, err := r.queries.ListAdminRecipients(ctx)
	if err != nil {
		return domain.SubmissionNotice{}, persistenceError(err)
	}
	return domain.SubmissionNotice{Title: posting.Title, RecruiterName: posting.RecruiterName, AdminEmails: admins}, nil
}

// Withdraw takes a posting out of the Admin queue under the posting lock, so it cannot cross an Admin's
// decision. Withdrawing one that was already taken out succeeds and changes nothing.
func (r *Repository) Withdraw(ctx context.Context, recruiterID, id uuid.UUID) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		current, err := q.LockOwnedPosting(ctx, LockOwnedPostingParams{ID: id, RecruiterID: recruiterID})
		if err != nil {
			return err
		}
		if domain.Status(current.Status) != domain.StatusPending {
			return domain.ErrNotInReview
		}
		return q.WithdrawPosting(ctx, WithdrawPostingParams{ID: id, RecruiterID: recruiterID})
	})
	return persistenceError(err)
}

// submit sends a posting that is in status from and reports whether it changed anything.
func (r *Repository) submit(ctx context.Context, recruiterID, id uuid.UUID, policyVersion string, from domain.Status) (bool, error) {
	changed := false
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		current, err := q.LockOwnedPosting(ctx, LockOwnedPostingParams{ID: id, RecruiterID: recruiterID})
		if err != nil {
			return err
		}
		status := domain.Status(current.Status)
		switch {
		case status != domain.StatusPending && status != domain.StatusRejected:
			return domain.ErrNotEditable
		case status == domain.StatusPending && current.ReviewSubmitted:
			return nil
		case status == domain.StatusRejected && from == domain.StatusPending:
			return domain.ErrResubmitRequired
		case status == domain.StatusPending && from == domain.StatusRejected:
			return domain.ErrNotRejected
		}
		// Checked once the posting is known to be the Recruiter's and ready to be sent: another Recruiter's posting
		// stays not found, and repeating a submit that already reached the queue succeeds above.
		if err := domain.CheckPolicyVersion(policyVersion); err != nil {
			return err
		}
		// A posting created before salaries were required may have none; it needs one to be reviewed.
		if err := domain.SalaryRequired(domain.MissingAmounts(current.SalaryMin, current.SalaryMax)...); err != nil {
			return err
		}
		count, err := q.CountCoreQuestions(ctx, current.JdID)
		if err != nil {
			return err
		}
		if count == 0 {
			return domain.ErrBankNotReady
		}
		if current.InterviewDuration != nil && int64(*current.InterviewDuration) < domain.InterviewQuestionCount(int64(count), current.TargetQuestionCount) {
			return domain.ErrDurationTooShort
		}
		if count > domain.MaxQuestionBankSize {
			return domain.ErrBankLimitReached
		}
		// A run longer than the bank could never stop an interview: the Recruiter fixes it before review.
		if err := domain.CheckEarlyStopRun(current.EarlyStopRun, count); err != nil {
			return err
		}
		incomplete, err := q.CountIncompleteGrading(ctx, CountIncompleteGradingParams{
			JdID: current.JdID, RecruiterID: recruiterID, MaxRunes: qbdomain.MaxExpectedAnswerRunes, MaxWords: qbdomain.MaxExpectedAnswerWords})
		if err != nil {
			return err
		}
		if incomplete > 0 {
			return domain.ErrGradingIncomplete
		}
		// Metric coverage (KAN-377): the bank must be able to cover every active metric within the session's
		// question limit, or no Candidate could start. Read under the posting lock taken above, so a bank or
		// weight change cannot slip in between this check and the submission.
		coverage, err := evaluationrepository.BankCoverage(ctx, tx, id, current.JdID, r.limit(ctx))
		if err != nil {
			return err
		}
		if !coverage.Passes {
			return domain.ErrMetricCoverageIncomplete
		}
		if _, _, err := checkReferences(ctx, q, recruiterID, &current.RequiredAvatarID, &current.RequiredVoiceID); err != nil {
			return err
		}
		fingerprint, err := q.GetPostingFingerprint(ctx, id)
		if err != nil {
			return err
		}
		// Sending a rejected posting back exactly as it was would only repeat the Admin's work.
		if status == domain.StatusRejected && fingerprint.Submitted == fingerprint.Current {
			return domain.ErrUnchangedSinceRejection
		}
		if err := q.SubmitPosting(ctx, SubmitPostingParams{ID: id, RecruiterID: recruiterID, PolicyVersion: policyVersion, Fingerprint: fingerprint.Current}); err != nil {
			return err
		}
		changed = true
		return nil
	})
	if err != nil {
		return false, persistenceError(err)
	}
	return changed, nil
}

// guardQuestionBank keeps the bank from outliving the JD it was generated from. While pending, the
// change is refused until the Recruiter deletes the questions. A rejected posting's bank is cleared in the same
// transaction when its inputs change, unless the Recruiter looked at the change and keeps the questions, all of
// them or all but some.
func guardQuestionBank(ctx context.Context, q *Queries, jdID uuid.UUID, status domain.Status, patch domain.Edit) error {
	count, err := q.CountCoreQuestions(ctx, jdID)
	if err != nil || count == 0 {
		return err
	}
	if status == domain.StatusPending {
		return domain.ErrRequirementsLocked
	}
	if !patch.KeepQuestions {
		return q.DeleteCoreQuestions(ctx, jdID)
	}
	if len(patch.RemoveQuestionIDs) == 0 {
		return nil
	}
	return q.DeleteSomeCoreQuestions(ctx, DeleteSomeCoreQuestionsParams{JdID: jdID, Ids: patch.RemoveQuestionIDs})
}

// dropUnchangedBankInputs removes the refinement note, seniority and requirements from the patch
// when they equal the stored values, so only real changes reach guardQuestionBank. validatePatch
// has already turned a null note into "".
func dropUnchangedBankInputs(ctx context.Context, q *Queries, jdID uuid.UUID, patch *domain.Edit) error {
	if patch.RefinementNote.Present {
		current, err := q.GetJDRefinementNote(ctx, jdID)
		if err != nil {
			return err
		}
		if *patch.RefinementNote.Value == current {
			patch.RefinementNote = domain.StringChange{}
		}
	}
	if patch.SeniorityLevel.Present {
		level, err := q.GetJDLevelName(ctx, jdID)
		if err != nil {
			return err
		}
		if sameSeniority(level, *patch.SeniorityLevel.Value) {
			patch.SeniorityLevel = domain.StringChange{}
		}
	}
	if patch.Requirements.Present {
		rows, err := q.ListRequirements(ctx, jdID)
		if err != nil {
			return err
		}
		current := make([]domain.PostingRequirement, 0, len(rows))
		for _, row := range rows {
			current = append(current, domain.PostingRequirement{Name: row.Name, Target: row.Target, Type: domain.RequirementType(row.Type)})
		}
		if domain.SameRequirements(current, *patch.Requirements.Value) {
			patch.Requirements = domain.RequirementsChange{}
		}
	}
	return nil
}

// sameSeniority compares a level name the way GetLevelIDByName resolves it (lower(name) = lower(@name)), so
// "Senior" sent back for a stored "senior" is not read as a change that the question bank would refuse.
func sameSeniority(stored, sent string) bool {
	return strings.EqualFold(stored, strings.TrimSpace(sent))
}

func updateParams(recruiterID, id uuid.UUID, patch domain.Edit) UpdatePostingParams {
	p := UpdatePostingParams{
		ID: id, RecruiterID: recruiterID,
		SetTitle: patch.Title.Present, SetLocation: patch.Location.Present, Location: patch.Location.Value,
		SetEmploymentType: patch.EmploymentType.Present, EmploymentType: patch.EmploymentType.Value,
		SetSalaryMin: patch.SalaryMin.Present, SalaryMin: patch.SalaryMin.Value,
		SetSalaryMax: patch.SalaryMax.Present, SalaryMax: patch.SalaryMax.Value,
		SetSalaryCurrency:       patch.SalaryCurrency.Present,
		SetInterviewWindowHours: patch.InterviewWindowHours.Present, InterviewWindowHours: windowHours(patch.InterviewWindowHours.Value),
		SetInterviewDuration: patch.InterviewDuration.Present, InterviewDuration: patch.InterviewDuration.Value,
		SetTargetQuestionCount: patch.TargetQuestionCount.Present, TargetQuestionCount: patch.TargetQuestionCount.Value,
		SetEarlyStopRun: patch.EarlyStopRun.Present, EarlyStopRun: patch.EarlyStopRun.Value,
		SetAvatar: patch.RequiredAvatarID.Present, SetVoice: patch.RequiredVoiceID.Present,
	}
	if patch.Title.Value != nil {
		p.Title = *patch.Title.Value
	}
	if patch.SalaryCurrency.Value != nil {
		p.SalaryCurrency = *patch.SalaryCurrency.Value
	}
	if patch.RequiredAvatarID.Value != nil {
		p.RequiredAvatarID = *patch.RequiredAvatarID.Value
	}
	if patch.RequiredVoiceID.Value != nil {
		p.RequiredVoiceID = *patch.RequiredVoiceID.Value
	}
	return p
}

// merged is the value a field will have after the patch.
func merged(change domain.Int32Change, current *int32) *int32 {
	if change.Present {
		return change.Value
	}
	return current
}

// checkReferences validates the presentation the Candidate will be interviewed with and returns
// the names. A nil ID is not being changed. Both checks run inside the write transaction.
func checkReferences(ctx context.Context, q *Queries, recruiterID uuid.UUID, avatarID, voiceID *uuid.UUID) (avatar, voice *string, err error) {
	if avatarID != nil {
		name, err := q.OwnedAvatarName(ctx, OwnedAvatarNameParams{AvatarID: *avatarID, UserID: recruiterID})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, domain.ErrAvatarNotOwned
		}
		if err != nil {
			return nil, nil, err
		}
		avatar = &name
	}
	if voiceID != nil {
		name, err := q.ActiveVoiceName(ctx, *voiceID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, domain.ErrVoiceNotActive
		}
		if err != nil {
			return nil, nil, err
		}
		voice = &name
	}
	return avatar, voice, nil
}

func levelID(ctx context.Context, q *Queries, owner uuid.UUID, level domain.Level) (uuid.UUID, error) {
	id, err := q.GetLevelIDByName(ctx, GetLevelIDByNameParams{Name: string(level), OwnerID: owner})
	if errors.Is(err, pgx.ErrNoRows) {
		// Migration 000007 seeds the built-in levels; a recruiter's own level that does not exist is their mistake.
		if level.Valid() {
			return uuid.Nil, apperror.Wrap(apperror.CodeInternal, "job posting persistence failed", errors.New("seniority level is not seeded: "+string(level)))
		}
		return uuid.Nil, apperror.New(apperror.CodeValidation, "seniority_level is not one of the levels available to your account")
	}
	return id, err
}

func saveRequirements(ctx context.Context, q *Queries, jdID uuid.UUID, rows []domain.PostingRequirement) error {
	if len(rows) == 0 {
		return nil
	}
	params := InsertRequirementsParams{JdID: jdID}
	for _, row := range rows {
		params.Names = append(params.Names, row.Name)
		params.Targets = append(params.Targets, row.Target)
		params.Types = append(params.Types, string(row.Type))
	}
	return q.InsertRequirements(ctx, params)
}

// consumeDocument claims an uploaded PDF's key for the Recruiter and returns it as job_descriptions.content_path.
// A typed JD has no key: nothing is claimed and the column is NULL.
func consumeDocument(ctx context.Context, tx pgx.Tx, recruiterID uuid.UUID, key string) (*string, error) {
	if key == "" {
		return nil, nil
	}
	if err := uploadgrant.Consume(ctx, tx, recruiterID, key, uploadgrant.PurposeJobPostingPDF); err != nil {
		return nil, err
	}
	return &key, nil
}

// storedPath reads job_descriptions.content_path, which migration 000010 made nullable for
// Role Profiles that keep raw_text instead. A Job Posting always stores its JD as an object, so
// a missing key only shows up as a storage error when the JD is read.
func storedPath(path *string) string {
	if path == nil {
		return ""
	}
	return *path
}

// namedRef turns a nullable reference into nil. The uuid override maps NULL to uuid.Nil.
func namedRef(id uuid.UUID, name *string) *domain.Ref {
	if id == uuid.Nil {
		return nil
	}
	return &domain.Ref{ID: id, Name: name}
}

func timePtr(ts pgtype.Timestamptz) *time.Time {
	if !ts.Valid {
		return nil
	}
	t := ts.Time
	return &t
}

func persistenceError(err error) error {
	if err == nil {
		return nil
	}
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.Wrap(apperror.CodeJobPostingNotFound, "job posting not found", err)
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" { // foreign_key_violation
		switch pgErr.ConstraintName {
		case "job_postings_required_avatar_id_fkey", "job_postings_required_voice_id_fkey":
			// The avatar or voice was deleted between the check and the write.
			return apperror.Wrap(apperror.CodeValidation, "the selected avatar or voice no longer exists", err)
		}
	}
	return apperror.Wrap(apperror.CodeInternal, "job posting persistence failed", err)
}
