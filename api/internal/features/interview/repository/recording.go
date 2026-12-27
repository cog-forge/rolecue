package repository

import (
	"context"
	"errors"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// GetCandidateRecording reads the recording state of one of the Candidate's interviews. Another
// Candidate's interview is not found.
func (r *Repository) GetCandidateRecording(ctx context.Context, candidateID, id uuid.UUID) (domain.RecordingState, error) {
	row, err := r.queries.GetCandidateRecordingState(ctx, GetCandidateRecordingStateParams{ID: id, CandidateID: candidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.RecordingState{}, domain.ErrInterviewNotFound
	}
	if err != nil {
		return domain.RecordingState{}, internal(err)
	}
	state := recordingState(row.ID, row.Type, row.RecordStatus, row.RecordPath, row.Completed, row.RecordEtag, row.RecordGrantCount)
	state.ConsentVersion = row.RecordingConsentVersion
	return state, nil
}

// SetRecordingUpload stores the key of a new upload grant and marks the recording uploading, with the
// consent version when one is given (empty keeps the stored consent). It reports false when the recording
// is no longer in a state a grant may replace, or when maxGrants grants were already issued.
func (r *Repository) SetRecordingUpload(ctx context.Context, candidateID, id uuid.UUID, key string, maxGrants int32, consentVersion string) (bool, error) {
	var consent *string
	if consentVersion != "" {
		consent = &consentVersion
	}
	updated, err := r.queries.SetRecordingUpload(ctx, SetRecordingUploadParams{
		RecordPath: &key, ID: id, CandidateID: candidateID, MaxGrants: maxGrants, ConsentVersion: consent,
	})
	if err != nil {
		return false, internal(err)
	}
	return updated == 1, nil
}

// SetRecordingStartedAt stores the client's MediaRecorder start clock on the interview once,
// so video-analysis observations can align accurately to question delivery timestamps.
func (r *Repository) SetRecordingStartedAt(ctx context.Context, candidateID, id uuid.UUID, startedAt time.Time) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE public.interviews i
		SET recording_started_at = COALESCE(i.recording_started_at, $1)
		WHERE i.id = $2
		  AND i.type = 'recruitment'
		  AND i.application_id IN (SELECT a.id FROM public.applications a WHERE a.candidate_id = $3)
	`, startedAt, id, candidateID)
	if err != nil {
		return internal(err)
	}
	return nil
}

// SetRecordingResult moves the upload at key to a final status and stores the object's ETag with it (empty
// for a failed upload). It reports false when that upload is no longer the current one, so a stale check
// cannot overwrite a newer grant.
func (r *Repository) SetRecordingResult(ctx context.Context, candidateID, id uuid.UUID, key string, status domain.RecordStatus, etag string) (bool, error) {
	var recordEtag *string
	if etag != "" {
		recordEtag = &etag
	}
	updated, err := r.queries.SetRecordingResult(ctx, SetRecordingResultParams{
		RecordStatus: string(status), ID: id, RecordPath: &key, CandidateID: candidateID, RecordEtag: recordEtag,
	})
	if err != nil {
		return false, internal(err)
	}
	return updated == 1, nil
}

// FailChangedRecording marks a ready recording failed when the object at key no longer matches its stored
// ETag. It reports false when the recording already changed.
func (r *Repository) FailChangedRecording(ctx context.Context, id uuid.UUID, key string) (bool, error) {
	updated, err := r.queries.FailChangedRecording(ctx, FailChangedRecordingParams{ID: id, RecordPath: &key})
	if err != nil {
		return false, internal(err)
	}
	return updated == 1, nil
}

// RecruiterOwnsApplication reports whether the Application belongs to a posting of the Recruiter under
// the given Job Posting. Missing and foreign Applications are both false.
func (r *Repository) RecruiterOwnsApplication(ctx context.Context, recruiterID, jobPostingID, applicationID uuid.UUID) (bool, error) {
	owned, err := r.queries.RecruiterOwnsApplication(ctx, RecruiterOwnsApplicationParams{
		ID: applicationID, JobPostingID: jobPostingID, RecruiterID: recruiterID,
	})
	if err != nil {
		return false, internal(err)
	}
	return owned, nil
}

// GetApplicationRecording reads the interview of an Application. An Application without an interview is
// not found.
func (r *Repository) GetApplicationRecording(ctx context.Context, applicationID uuid.UUID) (domain.RecordingState, error) {
	row, err := r.queries.GetApplicationRecordingState(ctx, &applicationID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.RecordingState{}, domain.ErrInterviewNotFound
	}
	if err != nil {
		return domain.RecordingState{}, internal(err)
	}
	return recordingState(row.ID, row.Type, row.RecordStatus, row.RecordPath, row.Completed, row.RecordEtag, row.RecordGrantCount), nil
}

// ListTranscript returns the turns of an interview in position order. The answer is nil when the
// question was never answered.
func (r *Repository) ListTranscript(ctx context.Context, interviewID uuid.UUID) ([]domain.TranscriptTurn, error) {
	rows, err := r.queries.ListRecruitmentTurns(ctx, interviewID)
	if err != nil {
		return nil, internal(err)
	}
	turns := make([]domain.TranscriptTurn, 0, len(rows))
	for _, row := range rows {
		turns = append(turns, domain.TranscriptTurn{
			Position: row.Position, QuestionNumber: row.QuestionNumber, Kind: domain.TurnKind(row.Kind),
			Question: row.Question, Answer: row.Answer, Heard: row.Heard, Skipped: row.Skipped,
		})
	}
	return turns, nil
}

// FailStaleRecordings marks failed the recordings of completed recruitment interviews still none since
// before noneBefore or uploading since before uploadingBefore (both against the completion time) and
// returns what changed. Rows another transaction holds are skipped and picked up by the next run.
func (r *Repository) FailStaleRecordings(ctx context.Context, noneBefore, uploadingBefore time.Time) ([]domain.RecordingChange, error) {
	rows, err := r.queries.FailStaleRecordings(ctx, FailStaleRecordingsParams{
		NoneBefore:      pgtype.Timestamptz{Time: noneBefore, Valid: true},
		UploadingBefore: pgtype.Timestamptz{Time: uploadingBefore, Valid: true},
	})
	if err != nil {
		return nil, internal(err)
	}
	changes := make([]domain.RecordingChange, 0, len(rows))
	for _, row := range rows {
		changes = append(changes, domain.RecordingChange{
			InterviewID: row.ID, From: domain.RecordStatus(row.PreviousStatus), To: domain.RecordFailed,
		})
	}
	return changes, nil
}

// ListExpiredRecordings returns up to limit stored recordings whose Application reached its final decision
// before decidedBefore.
func (r *Repository) ListExpiredRecordings(ctx context.Context, decidedBefore time.Time, limit int32) ([]domain.StoredRecording, error) {
	rows, err := r.queries.ListExpiredRecordings(ctx, ListExpiredRecordingsParams{
		DecidedBefore: pgtype.Timestamptz{Time: decidedBefore, Valid: true},
		BatchSize:     limit,
	})
	if err != nil {
		return nil, internal(err)
	}
	recordings := make([]domain.StoredRecording, 0, len(rows))
	for _, row := range rows {
		recordings = append(recordings, domain.StoredRecording{InterviewID: row.ID, Key: row.RecordPath})
	}
	return recordings, nil
}

// ClearDeletedRecording clears the key of a recording whose object was deleted and marks it deleted. It
// reports false when the key is no longer the interview's (already cleared).
func (r *Repository) ClearDeletedRecording(ctx context.Context, id uuid.UUID, key string) (bool, error) {
	updated, err := r.queries.ClearDeletedRecording(ctx, ClearDeletedRecordingParams{ID: id, RecordPath: &key})
	if err != nil {
		return false, internal(err)
	}
	return updated == 1, nil
}

// RecordAccess writes one audit row for a successful Recruiter read of a recording or transcript.
func (r *Repository) RecordAccess(ctx context.Context, recruiterID, applicationID, interviewID uuid.UUID, action string) error {
	err := r.queries.InsertRecruiterAccess(ctx, InsertRecruiterAccessParams{
		RecruiterID: recruiterID, ApplicationID: applicationID, InterviewID: interviewID, Action: action,
	})
	if err != nil {
		return internal(err)
	}
	return nil
}

// ListAccessAudit returns one page of the Recruiter access audit, newest first, and the total that match.
func (r *Repository) ListAccessAudit(ctx context.Context, filter domain.AccessAuditFilter) (domain.AccessAuditPage, error) {
	total, err := r.queries.CountRecruiterAccessAudit(ctx, CountRecruiterAccessAuditParams{
		RecruiterID: filter.RecruiterID, ApplicationID: filter.ApplicationID,
	})
	if err != nil {
		return domain.AccessAuditPage{}, internal(err)
	}
	rows, err := r.queries.ListRecruiterAccessAudit(ctx, ListRecruiterAccessAuditParams{
		RecruiterID: filter.RecruiterID, ApplicationID: filter.ApplicationID,
		PageSize: filter.PageSize, PageOffset: (filter.Page - 1) * filter.PageSize,
	})
	if err != nil {
		return domain.AccessAuditPage{}, internal(err)
	}
	items := make([]domain.AccessAuditEntry, 0, len(rows))
	for _, row := range rows {
		items = append(items, domain.AccessAuditEntry{
			ID: row.ID, RecruiterID: row.RecruiterID, ApplicationID: row.ApplicationID,
			InterviewID: row.InterviewID, Action: row.Action, CreatedAt: row.CreatedAt.Time,
			RecruiterName: row.RecruiterName, RecruiterEmail: row.RecruiterEmail,
			CandidateName: row.CandidateName, JobPostingTitle: row.JobPostingTitle,
		})
	}
	return domain.AccessAuditPage{Items: items, Total: total, Page: filter.Page, PageSize: filter.PageSize}, nil
}

// ListExpiredCVs returns up to limit CV files of Applications rejected at the CV stage before decidedBefore.
func (r *Repository) ListExpiredCVs(ctx context.Context, decidedBefore time.Time, limit int32) ([]domain.StoredCV, error) {
	rows, err := r.queries.ListExpiredCVs(ctx, ListExpiredCVsParams{
		DecidedBefore: pgtype.Timestamptz{Time: decidedBefore, Valid: true}, BatchSize: limit,
	})
	if err != nil {
		return nil, internal(err)
	}
	cvs := make([]domain.StoredCV, 0, len(rows))
	for _, row := range rows {
		cvs = append(cvs, domain.StoredCV{ApplicationID: row.ID, Key: row.CvPath})
	}
	return cvs, nil
}

// ClearExpiredCV clears the key of a CV whose object was deleted. It reports false when the key is no
// longer the Application's (already cleared).
func (r *Repository) ClearExpiredCV(ctx context.Context, applicationID uuid.UUID, key string) (bool, error) {
	updated, err := r.queries.ClearExpiredCV(ctx, ClearExpiredCVParams{ID: applicationID, CvPath: &key})
	if err != nil {
		return false, internal(err)
	}
	return updated == 1, nil
}

// ClearExpiredTranscripts clears the answers and per-turn feedback of up to limit interviews completed
// before completedBefore and returns how many turns it cleared.
func (r *Repository) ClearExpiredTranscripts(ctx context.Context, completedBefore time.Time, limit int32) (int, error) {
	cleared, err := r.queries.ClearExpiredTranscripts(ctx, ClearExpiredTranscriptsParams{
		CompletedBefore: pgtype.Timestamptz{Time: completedBefore, Valid: true}, BatchSize: limit,
	})
	if err != nil {
		return 0, internal(err)
	}
	return int(cleared), nil
}

func recordingState(id uuid.UUID, interviewType, status string, path *string, completed bool, etag *string, grants int32) domain.RecordingState {
	return domain.RecordingState{
		InterviewID:  id,
		Type:         domain.Type(interviewType),
		RecordStatus: domain.RecordStatus(status),
		RecordPath:   path,
		Completed:    completed,
		RecordETag:   etag,
		GrantCount:   grants,
	}
}
