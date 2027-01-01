package repository

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"strings"
	"time"

	evaluationdomain "github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	roadmapdomain "github.com/cog-forge/rolecue/api/internal/features/roadmap/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/ledger"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository stores interview sessions. Every write runs in one transaction. A recruitment start locks
// the posting row and then reads the Application, the order screening, the final decision and the expiry
// pass use, so they never wait on each other the other way round; it takes no wallet lock because the
// Candidate is not charged. A practice start locks only the Candidate's wallet row (through the ledger).
// Turns and the end of a session lock the session row.
type Repository struct {
	pool    *pgxpool.Pool
	queries *Queries
	// randomSource makes the random source of one start. A source is made per start because a seeded
	// generator is not safe for concurrent use and starts run concurrently.
	randomSource func() domain.RandomSource
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool, queries: New(pool), randomSource: func() domain.RandomSource { return globalRandom{} }}
}

// globalRandom draws from the package-level generator of math/rand/v2, which is randomly seeded and safe
// for concurrent use.
type globalRandom struct{}

func (globalRandom) IntN(n int) int { return rand.IntN(n) }

// SetRandomSource replaces the random source of the question sampling; newSource is called once for each
// start. It exists so a test can make the sample deterministic. Set it before the repository serves
// requests; nil keeps the default.
func (r *Repository) SetRandomSource(newSource func() domain.RandomSource) {
	if newSource != nil {
		r.randomSource = newSource
	}
}

// Create starts a session and reports whether it was created. A recruitment start returns the existing
// session for its Application without writing anything, so a repeat is a no-op. A practice start charges
// the Candidate once, in the same transaction as the rows it creates.
func (r *Repository) Create(ctx context.Context, params domain.CreateParams) (domain.Session, bool, error) {
	var session domain.Session
	created := false
	random := r.randomSource()
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		var interviewID uuid.UUID
		var err error
		if params.Type == domain.TypeRecruitment {
			interviewID, created, err = startRecruitment(ctx, q, random, params)
		} else {
			interviewID, created, err = startPracticeOnce(ctx, tx, q, random, params)
		}
		if err != nil {
			return err
		}
		session, err = readSession(ctx, q, params.CandidateID, interviewID)
		return err
	})
	if err != nil && params.StartKey != nil && isUniqueViolation(err) {
		// A concurrent start with the same key won; its transaction (and charge) is the only one kept.
		return r.sessionOfStartKey(ctx, params)
	}
	if err != nil {
		return domain.Session{}, false, internal(err)
	}
	return session, created, nil
}

// Existing resolves a start replay without creating a session. It is used when the daily budget is
// exhausted: a session already accepted must remain reachable. Every lookup checks Candidate ownership.
func (r *Repository) Existing(ctx context.Context, p domain.CreateParams) (domain.Session, bool, error) {
	var id uuid.UUID
	var err error
	if p.Type == domain.TypePractice {
		if p.StartKey != nil {
			id, err = r.queries.FindInterviewByStartKey(ctx, p.StartKey)
			if err == nil {
				session, readErr := r.Get(ctx, p.CandidateID, id)
				if readErr == nil {
					readErr = checkStartIntent(session.FocusItemID, p.FocusItemID)
				}
				return session, readErr == nil, readErr
			}
			if !errors.Is(err, pgx.ErrNoRows) {
				return domain.Session{}, false, internal(err)
			}
		}
		if _, err = r.queries.GetOwnedRoleProfile(ctx, GetOwnedRoleProfileParams{ID: *p.RoleProfileID, CandidateID: p.CandidateID}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domain.Session{}, false, domain.ErrRoleProfileNotFound
			}
			return domain.Session{}, false, internal(err)
		}
		id, err = r.queries.FindUnfinishedPractice(ctx, p.RoleProfileID)
	} else {
		if _, err = r.queries.GetApplicationPosting(ctx, GetApplicationPostingParams{ID: *p.ApplicationID, CandidateID: p.CandidateID}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domain.Session{}, false, domain.ErrApplicationNotFound
			}
			return domain.Session{}, false, internal(err)
		}
		id, err = r.queries.FindInterviewByApplication(ctx, p.ApplicationID)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Session{}, false, nil
	}
	if err != nil {
		return domain.Session{}, false, internal(err)
	}
	session, err := r.Get(ctx, p.CandidateID, id)
	return session, err == nil, err
}

// FocusState reads what a focused start needs to know before anything is generated or charged: that the
// profile is the Candidate's, that the topic belongs to it, and how many bank questions the topic has. It is a
// plain read; the start checks everything again under the practice start lock.
func (r *Repository) FocusState(ctx context.Context, candidateID, profileID, focus uuid.UUID) (domain.FocusState, error) {
	profile, err := r.queries.GetOwnedRoleProfile(ctx, GetOwnedRoleProfileParams{ID: profileID, CandidateID: candidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.FocusState{}, domain.ErrRoleProfileNotFound
	}
	if err != nil {
		return domain.FocusState{}, internal(err)
	}
	topic, err := r.queries.GetFocusTopic(ctx, GetFocusTopicParams{ItemID: focus, RoleProfileID: profileID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.FocusState{}, apperror.New(apperror.CodeValidation, "focus_item_id is not a topic of this role profile")
	}
	if err != nil {
		return domain.FocusState{}, internal(err)
	}
	count, err := r.queries.CountTopicBankQuestions(ctx, CountTopicBankQuestionsParams{JdID: profile.JdID, ItemID: &focus})
	if err != nil {
		return domain.FocusState{}, internal(err)
	}
	return domain.FocusState{Questions: int(count), RoadmapReady: topic.GenerationStatus == string(roadmapdomain.StatusReady)}, nil
}

// sessionOfStartKey returns the session a practice start key created, after losing the insert race.
func (r *Repository) sessionOfStartKey(ctx context.Context, params domain.CreateParams) (domain.Session, bool, error) {
	var session domain.Session
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		id, err := q.FindInterviewByStartKey(ctx, params.StartKey)
		if err != nil {
			return err
		}
		session, err = readSession(ctx, q, params.CandidateID, id)
		if err != nil {
			return err
		}
		return checkStartIntent(session.FocusItemID, params.FocusItemID)
	})
	if err != nil {
		return domain.Session{}, false, internal(err)
	}
	return session, false, nil
}

// checkStartIntent compares what a start key created with what the same key asks for now. The key names one
// intent: the same key with another focus would show the Candidate one topic while the server returns a
// session of another, so it is a conflict, never a silent replay.
func checkStartIntent(stored, requested *uuid.UUID) error {
	if (stored == nil) != (requested == nil) || (stored != nil && *stored != *requested) {
		return domain.ErrStartIntentConflict
	}
	return nil
}

// isUniqueViolation reports a duplicate key, whatever the error was wrapped in.
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// Get reads one of the Candidate's sessions. Another Candidate's session is not found.
func (r *Repository) Get(ctx context.Context, candidateID, id uuid.UUID) (domain.Session, error) {
	var session domain.Session
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		var err error
		session, err = readSession(ctx, r.queries.WithTx(tx), candidateID, id)
		return err
	})
	if err != nil {
		return domain.Session{}, internal(err)
	}
	return session, nil
}

// AppendTurn stores the answer to the next core question, and drops a follow-up still open: a client
// answering over REST is never shown it, and the live socket never answers a core question while one is
// open (a delivered core question refuses a late follow-up, see SaveFollowUp). A retry of an answer already stored returns the
// session unchanged. The rules are in domain.AcceptAnswer and run under the session lock. The turn stores
// the question text as it was asked.
func (r *Repository) AppendTurn(ctx context.Context, candidateID, id uuid.UUID, position int32, answer string) (domain.Session, error) {
	return r.appendAnswer(ctx, candidateID, id, func(q *Queries, turns []domain.Turn, questionCount int32) error {
		slot, unchanged, err := domain.AcceptAnswer(turns, questionCount, position, answer)
		if err != nil || unchanged {
			return err
		}
		return insertCoreTurn(ctx, q, id, slot, &answer)
	})
}

// insertCoreTurn stores the turn of the core question at slot; a nil answer is a skip. The question text is
// the one the interviewer spoke when it was delivered live.
func insertCoreTurn(ctx context.Context, q *Queries, id uuid.UUID, slot domain.Slot, answer *string) error {
	question, err := q.GetInterviewQuestion(ctx, GetInterviewQuestionParams{InterviewID: id, Position: slot.QuestionNumber})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrTurnConflict
	}
	if err != nil {
		return internal(err)
	}
	return insertTurn(ctx, q, InsertInterviewTurnParams{
		InterviewID: id, Position: slot.Position, Kind: string(domain.TurnCore), Question: question.Content, Answer: answer,
		Skipped: answer == nil, AskedAt: question.AskedAt,
	})
}

// AppendFollowUp stores the answer to a follow-up the live interviewer asked, together with the
// follow-up's text and the time it was asked. A retry of a stored answer changes nothing.
func (r *Repository) AppendFollowUp(ctx context.Context, candidateID, id uuid.UUID, followUp domain.AskedQuestion, answer string, followUpLimit int32) (domain.Session, error) {
	return r.appendAnswer(ctx, candidateID, id, func(q *Queries, turns []domain.Turn, _ int32) error {
		unchanged, err := domain.ClassifyTurn(turns, domain.TurnFollowUp, followUp.Position, answer)
		if err != nil || unchanged {
			return err
		}
		return insertFollowUpTurn(ctx, q, id, turns, followUp, &answer, followUpLimit)
	})
}

// insertFollowUpTurn stores the turn of the follow-up the live interviewer asked; a nil answer is a skip.
func insertFollowUpTurn(ctx context.Context, q *Queries, id uuid.UUID, turns []domain.Turn, followUp domain.AskedQuestion, answer *string, followUpLimit int32) error {
	open, err := openFollowUp(ctx, q, id, turns)
	if err != nil {
		return err
	}
	if open != nil {
		if open.Position != followUp.Position || open.QuestionNumber != followUp.QuestionNumber || open.Text != followUp.Text {
			return domain.ErrTurnConflict
		}
		followUp = *open
	} else {
		// Accept an in-flight follow-up from before KAN-409 with the previous slot rules.
		guideline, err := sessionGuideline(ctx, q, id)
		if err != nil {
			return err
		}
		text := ""
		if answer != nil {
			text = *answer
		}
		if _, _, err := domain.AcceptFollowUp(turns, guideline.EffectiveFollowUpLimit(followUpLimit), followUp.Position, text); err != nil {
			return err
		}
	}
	return insertTurn(ctx, q, InsertInterviewTurnParams{
		InterviewID: id, Position: followUp.Position, Kind: string(domain.TurnFollowUp), Question: followUp.Text, Answer: answer,
		Skipped: answer == nil, AskedAt: pgtype.Timestamptz{Time: followUp.AskedAt, Valid: true},
	})
}

// SkipTurn stores a deliberate skip of the open question, core or follow-up (KAN-410): a turn without an
// answer, under the same rules and lock as an answer. A repeated skip changes nothing. The draft of the
// question is dropped with it.
func (r *Repository) SkipTurn(ctx context.Context, candidateID, id uuid.UUID, question domain.AskedQuestion, followUpLimit int32) (domain.Session, error) {
	return r.appendAnswer(ctx, candidateID, id, func(q *Queries, turns []domain.Turn, questionCount int32) error {
		unchanged, err := domain.ClassifySkip(turns, question.Kind, question.Position)
		if err != nil || unchanged {
			return err
		}
		if question.Kind == domain.TurnFollowUp {
			return insertFollowUpTurn(ctx, q, id, turns, question, nil, followUpLimit)
		}
		slot, ok := domain.NextCore(turns, questionCount)
		if !ok || slot.Position != question.Position {
			return domain.ErrTurnConflict
		}
		if err := insertCoreTurn(ctx, q, id, slot, nil); err != nil {
			return err
		}
		// A skipped core question is weak without a model call (KAN-392), stored with the skip.
		return setSignal(ctx, q, id, slot.QuestionNumber, domain.SignalWeak, domain.SignalFromSkip)
	})
}

// MarkSTTFailed records that a recording of the core question could not be turned into text (KAN-410).
func (r *Repository) MarkSTTFailed(ctx context.Context, candidateID, id uuid.UUID, questionNumber int32) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		if _, err := lockSession(ctx, q, candidateID, id); err != nil {
			return err
		}
		return q.MarkQuestionSTTFailed(ctx, MarkQuestionSTTFailedParams{InterviewID: id, Position: questionNumber})
	})
	if err != nil {
		return internal(err)
	}
	return nil
}

// appendAnswer runs one answer write under the session lock: it refuses a completed session and a
// recruitment session whose window closed, lets store decide and write, and reads the session back.
func (r *Repository) appendAnswer(ctx context.Context, candidateID, id uuid.UUID, store func(q *Queries, turns []domain.Turn, questionCount int32) error) (domain.Session, error) {
	var session domain.Session
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		header, err := lockSession(ctx, q, candidateID, id)
		if err != nil {
			return err
		}
		if header.CompletedAt.Valid {
			return domain.ErrInterviewCompleted
		}
		if err := requireOpenWindow(ctx, q, header.ApplicationID); err != nil {
			return err
		}
		questionCount, turns, err := readTurns(ctx, q, id)
		if err != nil {
			return err
		}
		if err := store(q, turns, questionCount); err != nil {
			return err
		}
		session, err = readSession(ctx, q, candidateID, id)
		return err
	})
	if err != nil {
		return domain.Session{}, internal(err)
	}
	return session, nil
}

// insertTurn stores one answer. A stored answer, spoken or typed, drops the session's draft.
func insertTurn(ctx context.Context, q *Queries, params InsertInterviewTurnParams) error {
	return insertTurnWithDraft(ctx, q, params, nil, false)
}

func insertTurnWithDraft(ctx context.Context, q *Queries, params InsertInterviewTurnParams, draft *domain.AnswerDraft, confirmedVoice bool) error {
	// If skipping or submitting text while a draft exists for this position, read the draft's telemetry
	// before DeleteAnswerDraft removes it, without misclassifying a typed answer as voice.
	if draft == nil {
		if row, err := q.GetAnswerDraft(ctx, params.InterviewID); err == nil && row.Position == params.Position {
			draft = &domain.AnswerDraft{
				Position: row.Position, Kind: domain.TurnKind(row.Kind), Question: row.Question,
				AskedAt: row.AskedAt.Time, Transcript: row.Transcript,
				Audio: time.Duration(row.AudioMs) * time.Millisecond, Take: row.Take,
				LowConfidence: row.LowConfidence, ReplaceCount: row.ReplaceCount, AppendCount: row.AppendCount,
				ClientThinkingMs: row.ClientThinkingMs, WasHeld: row.WasHeld,
			}
		}
	}
	if err := q.DeleteAnswerDraft(ctx, params.InterviewID); err != nil {
		return internal(err)
	}
	if err := q.ClearOpenFollowUp(ctx, params.InterviewID); err != nil {
		return internal(err)
	}
	if err := q.InsertInterviewTurn(ctx, params); err != nil {
		return internal(err)
	}
	return writeTurnTelemetry(ctx, q, params, draft, confirmedVoice)
}

func writeTurnTelemetry(ctx context.Context, q *Queries, params InsertInterviewTurnParams, draft *domain.AnswerDraft, confirmedVoice bool) error {
	meta := domain.TurnTelemetryFromContext(ctx)
	inputMode := "text"
	if params.Skipped {
		inputMode = "skipped"
	} else if confirmedVoice {
		inputMode = "voice"
	}
	var speakingMs *int32
	var retakeCount, replaceCount, appendCount int32
	var lowConfidence, wasHeld bool
	clientThinkingMs := meta.ClientThinkingMs
	wasHeld = meta.WasHeld

	if draft != nil {
		if confirmedVoice {
			if ms := draft.Audio.Milliseconds(); ms > 0 {
				v := int32(ms)
				speakingMs = &v
			}
			if draft.Take > 1 {
				retakeCount = draft.Take - 1
			}
			replaceCount = draft.ReplaceCount
			appendCount = draft.AppendCount
			lowConfidence = draft.LowConfidence
		}
		wasHeld = wasHeld || draft.WasHeld
		if draft.ClientThinkingMs != nil && clientThinkingMs == nil {
			clientThinkingMs = draft.ClientThinkingMs
		}
	}
	if clientThinkingMs != nil && *clientThinkingMs < 0 {
		clientThinkingMs = nil
	}
	var wordCount int32
	if params.Answer != nil {
		wordCount = int32(len(strings.Fields(*params.Answer)))
	}
	if err := q.UpsertTurnTelemetry(ctx, UpsertTurnTelemetryParams{
		InterviewID:        params.InterviewID,
		Position:           params.Position,
		InputMode:          inputMode,
		SpeakingDurationMs: speakingMs,
		ClientThinkingMs:   clientThinkingMs,
		RetakeCount:        retakeCount,
		ReplaceCount:       replaceCount,
		AppendCount:        appendCount,
		RepeatCount:        max(meta.RepeatCount, 0),
		NudgeCount:         max(meta.NudgeCount, 0),
		LowConfidence:      lowConfidence,
		WasHeld:            wasHeld,
		HadReconnect:       meta.HadReconnect,
		WordCount:          wordCount,
	}); err != nil {
		return internal(err)
	}
	return nil
}

// Deliver restores an open follow-up or freezes the next core question under the session lock.
// A repeat delivery returns the wording frozen the first time.
func (r *Repository) Deliver(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string) (domain.Delivery, error) {
	return r.deliver(ctx, candidateID, id, defaultProviderVoiceID, true)
}

// Peek is Deliver without delivering: the next core question with its current text, nothing frozen and
// no asked_at written, so a session's time limit does not start. The live engine peeks before the opening
// greeting; the first question is delivered after the Candidate's ready.
func (r *Repository) Peek(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string) (domain.Delivery, error) {
	return r.deliver(ctx, candidateID, id, defaultProviderVoiceID, false)
}

func (r *Repository) deliver(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string, mark bool) (domain.Delivery, error) {
	var delivery domain.Delivery
	err := r.atTurnBoundary(ctx, candidateID, id, defaultProviderVoiceID, func(q *Queries, turns []domain.Turn, questionCount int32, d *domain.Delivery) error {
		delivery = *d
		draft, err := openDraft(ctx, q, id, turns)
		if err != nil {
			return err
		}
		open, err := openFollowUp(ctx, q, id, turns)
		if err != nil {
			return err
		}
		if open != nil {
			delivery.Question, delivery.RestoredQuestion = open, true
			if draft != nil && draft.For(*open) {
				delivery.Draft = draft
			}
			return nil
		}
		// Existing sessions may have a follow-up stored only in a KAN-389 draft.
		if draft != nil && draft.Kind == domain.TurnFollowUp {
			delivery.Question = &domain.AskedQuestion{
				Position: draft.Position, QuestionNumber: domain.AnsweredCore(turns), Kind: domain.TurnFollowUp,
				Text: draft.Question, AskedAt: draft.AskedAt,
			}
			delivery.Draft, delivery.RestoredQuestion = draft, true
			return nil
		}
		slot, ok := domain.NextCore(turns, questionCount)
		if !ok {
			return nil
		}
		if !mark {
			question, err := q.GetInterviewQuestion(ctx, GetInterviewQuestionParams{InterviewID: id, Position: slot.QuestionNumber})
			if err != nil {
				return internal(err)
			}
			delivery.Question = &domain.AskedQuestion{
				Position: slot.Position, QuestionNumber: slot.QuestionNumber, Kind: domain.TurnCore, Text: question.Content,
				AskedAt: question.AskedAt.Time,
			}
			delivery.RestoredQuestion = question.AskedAt.Valid
			if draft != nil && draft.For(*delivery.Question) {
				delivery.Draft = draft
			}
			return nil
		}
		asked, err := q.MarkInterviewQuestionAsked(ctx, MarkInterviewQuestionAskedParams{InterviewID: id, Position: slot.QuestionNumber})
		if err != nil {
			return internal(err)
		}
		delivery.Question = &domain.AskedQuestion{
			Position: slot.Position, QuestionNumber: slot.QuestionNumber, Kind: domain.TurnCore,
			Text: asked.SpokenText, AskedAt: asked.AskedAt.Time,
		}
		delivery.RestoredQuestion = asked.PreviouslyDelivered
		if !asked.PreviouslyDelivered {
			if delivery.TopicChanged, err = topicChanged(ctx, q, id, slot.QuestionNumber); err != nil {
				return err
			}
		}
		if draft != nil && draft.For(*delivery.Question) {
			delivery.Draft = draft
		}
		if delivery.Deadline == nil {
			// The first delivered question starts the clock of a session with a time limit.
			delivery.Deadline = domain.SessionDeadline(delivery.TimeLimitMinutes, &asked.AskedAt.Time, delivery.WindowEndsAt)
		}
		return nil
	})
	if err != nil {
		return domain.Delivery{}, err
	}
	return delivery, nil
}

// FollowUpContext reads, under the session lock, what a follow-up decider needs when a follow-up slot is
// open after the last stored answer (domain.FollowUpSlot): the core question as it was asked, its answer
// and the earlier follow-ups with theirs, and the Job Description's requirements. It returns nil when no
// slot is open. The Delivery carries the session's position and provider voice, without a question.
func (r *Repository) FollowUpContext(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string, followUpLimit int32) (domain.Delivery, *domain.FollowUpContext, error) {
	var delivery domain.Delivery
	var pending *domain.FollowUpContext
	err := r.atTurnBoundary(ctx, candidateID, id, defaultProviderVoiceID, func(q *Queries, turns []domain.Turn, _ int32, d *domain.Delivery) error {
		delivery = *d
		guideline, err := sessionGuideline(ctx, q, id)
		if err != nil {
			return err
		}
		slot, ok := domain.FollowUpSlot(turns, guideline.EffectiveFollowUpLimit(followUpLimit))
		if !ok {
			return nil
		}
		core, err := q.GetInterviewQuestion(ctx, GetInterviewQuestionParams{InterviewID: id, Position: slot.QuestionNumber})
		if err != nil {
			return internal(err)
		}
		pending = &domain.FollowUpContext{
			Position: slot.Position, QuestionNumber: slot.QuestionNumber, Ordinal: slot.Ordinal, CoreQuestion: core.Content,
			Exchanges: []domain.Exchange{}, Requirements: []domain.Requirement{}, Guideline: guideline,
		}
		for _, turn := range turns {
			if turn.QuestionNumber == slot.QuestionNumber {
				pending.Exchanges = append(pending.Exchanges, domain.Exchange{Question: turn.Question, Answer: turn.Answer})
			}
		}
		if hints, err := q.GetInterviewQuestionHints(ctx, GetInterviewQuestionHintsParams{InterviewID: id, Position: slot.QuestionNumber}); err == nil {
			pending.ProbeIdeas, pending.RedFlags = hints.Probes, hints.RedFlags
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return internal(err)
		}
		rows, err := q.ListInterviewRequirements(ctx, id)
		if err != nil {
			return internal(err)
		}
		for _, row := range rows {
			pending.Requirements = append(pending.Requirements, domain.Requirement{Name: row.Name, Target: row.Target, Type: row.Type})
		}
		return nil
	})
	if err != nil {
		return domain.Delivery{}, nil, err
	}
	return delivery, pending, nil
}

// sessionGuideline reads the Interview Behavior Guideline the session started under (KAN-276). A session that
// recorded none, or an interview that started before guidelines existed, runs under the defaults. A stored
// value outside the vocabulary (the CHECK constraints make that impossible) falls back to its default.
func sessionGuideline(ctx context.Context, q *Queries, interviewID uuid.UUID) (domain.BehaviorGuideline, error) {
	row, err := q.GetInterviewGuideline(ctx, interviewID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.DefaultBehaviorGuideline(), nil
	}
	if err != nil {
		return domain.BehaviorGuideline{}, internal(err)
	}
	guideline := domain.BehaviorGuideline{Tone: row.Tone, QuestionLength: row.QuestionLength, FollowUpFocus: row.FollowUpFocus, AvoidTopics: row.AvoidTopics}
	if row.FollowUpMax != nil {
		limit := int32(*row.FollowUpMax)
		guideline.FollowUpMax = &limit
	}
	clean, _ := guideline.Sanitized()
	return clean, nil
}

// atTurnBoundary runs read under the session lock with the session's position and frozen provider voice:
// it refuses a completed session and a recruitment session whose window closed, the same rules as an
// answer.
func (r *Repository) atTurnBoundary(ctx context.Context, candidateID, id uuid.UUID, defaultProviderVoiceID string, read func(q *Queries, turns []domain.Turn, questionCount int32, d *domain.Delivery) error) error {
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		header, err := lockSession(ctx, q, candidateID, id)
		if err != nil {
			return err
		}
		if header.CompletedAt.Valid {
			return domain.ErrInterviewCompleted
		}
		if err := requireOpenWindow(ctx, q, header.ApplicationID); err != nil {
			return err
		}
		questionCount, turns, err := readTurns(ctx, q, id)
		if err != nil {
			return err
		}
		voice, err := q.FreezeInterviewVoice(ctx, FreezeInterviewVoiceParams{ID: id, DefaultProviderVoiceID: defaultProviderVoiceID})
		if err != nil {
			return internal(err)
		}
		d := domain.Delivery{
			Type: domain.Type(header.Type), QuestionCount: questionCount, AnsweredCount: int32(len(turns)),
			TimeLimitMinutes: header.TimeLimitMinutes, Deadline: domain.SessionDeadline(header.TimeLimitMinutes, timePtr(header.FirstAskedAt), timePtr(header.WindowEndsAt)),
			WindowEndsAt: timePtr(header.WindowEndsAt),
		}
		if voice != nil {
			d.ProviderVoiceID = *voice
		}
		if len(turns) == 0 {
			greeting, err := q.GetInterviewGreeting(ctx, id)
			if err != nil {
				return internal(err)
			}
			d.Greeting = &domain.GreetingContext{
				InterviewerName: greeting.InterviewerName, RoleTitle: greeting.RoleTitle, CompanyName: greeting.CompanyName,
			}
		}
		return read(q, turns, questionCount, &d)
	})
	if err != nil {
		return internal(err)
	}
	return nil
}

// evaluationStaleAfter is how long a pending evaluation may run before another Complete takes it over.
// It is longer than the service's evaluation timeout, so a live run is never taken over.
const evaluationStaleAfter = 3 * time.Minute

// End is the one end path of a session: a normal completion, the Candidate leaving early and the System
// Handler abandoning an idle session all go through it. Under the session lock it sets completed_at and
// the end reason once (domain.ReasonFor, from the answers stored) and, for a recruitment session, moves
// its Application from interview_eligible to interviewed in the same transaction, exactly as a normal
// completion does. Unanswered questions stay without a turn. It never charges, refunds or consumes a
// slot: those happen only at the start.
//
// It is idempotent: ending an ended session changes nothing and returns it, so a double click, two tabs or
// a reconnect racing a leave all see the first ending. A recruitment session whose window closed cannot be
// ended (APPLICATION_NOT_ELIGIBLE), the same rule as an answer.
//
// An abandonment (params.IdleBefore set) re-reads the last activity under the lock and does nothing,
// reporting ended false, when the session was active at or after IdleBefore: an answer stored while the
// System Handler was deciding keeps the session alive.
//
// StartEvaluation is true only for the one call that claimed the evaluation (the first ending, a
// failed evaluation, or a pending one whose run died), so the caller starts it once. A repeated end of a
// recruitment session claims nothing and reports no exhaustion unless params.RetryEvaluation is set: the
// System Handler retries those, and the Candidate must not learn that the evaluation failed.
func (r *Repository) End(ctx context.Context, params domain.EndParams) (result domain.EndResult, err error) {
	err = pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		header, err := lockSession(ctx, q, params.CandidateID, params.ID)
		if err != nil {
			return err
		}
		if !header.CompletedAt.Valid {
			if params.IdleBefore != nil {
				last, err := q.InterviewLastActivity(ctx, params.ID)
				if err != nil {
					return internal(err)
				}
				if !last.Time.Before(*params.IdleBefore) {
					result.Session, err = readSession(ctx, q, params.CandidateID, params.ID)
					return err
				}
			}
			if err := requireEndable(ctx, q, header.ApplicationID, params.ID); err != nil {
				return err
			}
			questionCount, turns, err := readTurns(ctx, q, params.ID)
			if err != nil {
				return err
			}
			// Time up never cuts an answer: the unconfirmed draft is the answer. Any other ending drops it.
			if params.Cause == domain.EndTimeLimit {
				draft, err := openDraft(ctx, q, params.ID, turns)
				if err != nil {
					return err
				}
				if draft != nil {
					if err := commitDraft(ctx, q, params.ID, *draft); err != nil {
						return err
					}
					if turns, err = listTurns(ctx, q, params.ID); err != nil {
						return err
					}
				}
			}
			if err := q.DeleteAnswerDraft(ctx, params.ID); err != nil {
				return internal(err)
			}
			if err := q.ClearOpenFollowUp(ctx, params.ID); err != nil {
				return internal(err)
			}
			reason := string(domain.ReasonFor(params.Cause, domain.AnsweredCore(turns), questionCount))
			if err := q.SetInterviewEnded(ctx, SetInterviewEndedParams{ID: params.ID, EndReason: &reason}); err != nil {
				return internal(err)
			}
			if header.ApplicationID != nil {
				if err := q.MarkApplicationInterviewed(ctx, *header.ApplicationID); err != nil {
					return internal(err)
				}
			}
			result.Ended = true
		}
		mayEvaluate := result.Ended || params.RetryEvaluation || domain.Type(header.Type) != domain.TypeRecruitment
		claimed := false
		if mayEvaluate {
			attempt, err := q.ClaimInterviewEvaluation(ctx, ClaimInterviewEvaluationParams{
				ID: params.ID, StaleSeconds: evaluationStaleAfter.Seconds(), MaxAttempts: domain.MaxEvaluationAttempts(domain.Type(header.Type)),
			})
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return internal(err)
			}
			if err == nil {
				claimed = true
				result.StartEvaluation = true
				result.EvaluationAttempt = attempt
			}
		}
		if !claimed {
			// The last allowed claim may have gone stale mid-run: nothing can ever finish it, so persist
			// a terminal state before reporting the exhaustion.
			if _, err := q.FailExhaustedStaleEvaluation(ctx, FailExhaustedStaleEvaluationParams{
				ID: params.ID, StaleSeconds: evaluationStaleAfter.Seconds(), MaxAttempts: domain.MaxEvaluationAttempts(domain.Type(header.Type)),
			}); err != nil {
				return internal(err)
			}
			exhausted, err := q.EvaluationAttemptsExhausted(ctx, EvaluationAttemptsExhaustedParams{
				ID: params.ID, StaleSeconds: evaluationStaleAfter.Seconds(), MaxAttempts: domain.MaxEvaluationAttempts(domain.Type(header.Type)),
			})
			if err != nil {
				return internal(err)
			}
			result.EvaluationExhausted = exhausted && mayEvaluate
		}
		result.Session, err = readSession(ctx, q, params.CandidateID, params.ID)
		return err
	})
	if err != nil {
		return domain.EndResult{}, internal(err)
	}
	return result, nil
}

// ListAbandoned returns up to limit unfinished sessions idle since before idleBefore, with their owners,
// for the System Handler. now is the time a recruitment window is judged at. The list is a hint: End
// checks again under the session lock.
func (r *Repository) ListAbandoned(ctx context.Context, now, idleBefore time.Time, limit int32) ([]domain.SessionRef, error) {
	rows, err := r.queries.ListAbandonedInterviews(ctx, ListAbandonedInterviewsParams{
		Now:        pgtype.Timestamptz{Time: now, Valid: true},
		IdleBefore: pgtype.Timestamptz{Time: idleBefore, Valid: true},
		BatchSize:  limit,
	})
	if err != nil {
		return nil, internal(err)
	}
	refs := make([]domain.SessionRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, domain.SessionRef{ID: row.ID, CandidateID: row.CandidateID})
	}
	return refs, nil
}

// ListTimedOut returns up to limit unfinished recruitment sessions whose time limit ran out before
// deadlineBefore, with their owners, for the System Handler. now is the time a recruitment window is judged
// at. The list is a hint: End takes the session lock and leaves an ended session as it is.
func (r *Repository) ListTimedOut(ctx context.Context, now, deadlineBefore time.Time, limit int32) ([]domain.SessionRef, error) {
	rows, err := r.queries.ListTimedOutInterviews(ctx, ListTimedOutInterviewsParams{
		Now:            pgtype.Timestamptz{Time: now, Valid: true},
		DeadlineBefore: pgtype.Timestamptz{Time: deadlineBefore, Valid: true},
		BatchSize:      limit,
	})
	if err != nil {
		return nil, internal(err)
	}
	refs := make([]domain.SessionRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, domain.SessionRef{ID: row.ID, CandidateID: row.CandidateID})
	}
	return refs, nil
}

// evaluationRetryAfter is how long a failed evaluation rests before the System Handler retries it, so a
// provider outage does not use all the attempts within a few job runs.
const evaluationRetryAfter = 5 * time.Minute

// ListEvaluationRetries returns up to limit completed recruitment sessions whose evaluation failed or whose
// run died, and that have attempts left, with their owners, for the System Handler. The list is a hint:
// End claims the evaluation under the session lock.
func (r *Repository) ListEvaluationRetries(ctx context.Context, limit int32) ([]domain.SessionRef, error) {
	rows, err := r.queries.ListEvaluationRetryInterviews(ctx, ListEvaluationRetryInterviewsParams{
		MaxAttempts:       domain.EvaluationMaxAttempts,
		RetryAfterSeconds: evaluationRetryAfter.Seconds(),
		StaleSeconds:      evaluationStaleAfter.Seconds(),
		BatchSize:         limit,
	})
	if err != nil {
		return nil, internal(err)
	}
	refs := make([]domain.SessionRef, 0, len(rows))
	for _, row := range rows {
		refs = append(refs, domain.SessionRef{ID: row.ID, CandidateID: row.CandidateID})
	}
	return refs, nil
}

// ReleaseEvaluationClaim undoes a claim whose run was refused before it started, so the refusal does not
// use up one of the allowed attempts.
func (r *Repository) ReleaseEvaluationClaim(ctx context.Context, id uuid.UUID) error {
	if err := r.queries.ReleaseInterviewEvaluationClaim(ctx, id); err != nil {
		return internal(err)
	}
	return nil
}

// MarkEvaluationFailed sets the evaluation status to failed unless it is already completed. The service
// calls it when an evaluation run panicked.
func (r *Repository) MarkEvaluationFailed(ctx context.Context, id uuid.UUID) error {
	if err := r.queries.MarkEvaluationFailed(ctx, id); err != nil {
		return internal(err)
	}
	return nil
}

// startPracticeOnce is startPractice behind two guards: an idempotency key that already created a session
// and an unfinished session for the same role profile both return that session, with created false, and
// charge nothing.
func startPracticeOnce(ctx context.Context, tx pgx.Tx, q *Queries, random domain.RandomSource, p domain.CreateParams) (uuid.UUID, bool, error) {
	if p.StartKey != nil {
		existing, err := q.FindInterviewByStartKey(ctx, p.StartKey)
		if err == nil {
			stored, focusErr := q.GetInterviewFocus(ctx, existing)
			if focusErr != nil {
				return uuid.Nil, false, internal(focusErr)
			}
			return existing, false, checkStartIntent(stored, p.FocusItemID)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return uuid.Nil, false, internal(err)
		}
	}
	// Ownership comes first. FindUnfinishedPractice is keyed by role profile only, so asking it before this
	// check would answer another Candidate's profile with that owner's session (or a different error than
	// an unknown id), which reveals that the profile exists.
	if _, err := q.GetOwnedRoleProfile(ctx, GetOwnedRoleProfileParams{ID: *p.RoleProfileID, CandidateID: p.CandidateID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return uuid.Nil, false, domain.ErrRoleProfileNotFound
		}
		return uuid.Nil, false, internal(err)
	}
	// Resuming the Candidate's unfinished session for this role profile is free, whatever the client
	// sent: a double click or a retry never debits twice. The advisory lock serializes concurrent starts.
	if err := q.LockPracticeStart(ctx, p.CandidateID.String()+":"+p.RoleProfileID.String()); err != nil {
		return uuid.Nil, false, internal(err)
	}
	existing, err := q.FindUnfinishedPractice(ctx, p.RoleProfileID)
	if err == nil {
		return existing, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, internal(err)
	}
	id, err := startPractice(ctx, tx, q, random, p)
	return id, err == nil, err
}

// startPractice creates a practice session from a confirmed role profile of the Candidate and charges the
// practice price when it is set. A failed charge rolls back the rows written before it.
func startPractice(ctx context.Context, tx pgx.Tx, q *Queries, random domain.RandomSource, p domain.CreateParams) (uuid.UUID, error) {
	profile, err := q.GetOwnedRoleProfile(ctx, GetOwnedRoleProfileParams{ID: *p.RoleProfileID, CandidateID: p.CandidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, domain.ErrRoleProfileNotFound
	}
	if err != nil {
		return uuid.Nil, internal(err)
	}
	if profile.Status != domain.RoleProfileConfirmed {
		return uuid.Nil, domain.ErrRoleProfileRequired
	}
	// A practice session has no posting and so no weights: every metric of the catalog is active.
	active, err := q.ListCatalogMetrics(ctx)
	if err != nil {
		return uuid.Nil, internal(err)
	}
	// Practice sampling never refuses for coverage (KAN-378): the Candidate cannot edit the bank, so a refusal
	// would be a dead end. It covers as many metrics as the bank allows; grading withholds the rest. It also
	// prefers what the Roadmap still needs, or only the focused topic (KAN-347).
	questions, err := practiceQuestions(ctx, q, random, profile.ID, profile.JdID, active, p.QuestionLimit, p.FocusItemID)
	if err != nil {
		return uuid.Nil, err
	}
	if err := checkPracticeReferences(ctx, q, p.CandidateID, p.AvatarID, p.VoiceID); err != nil {
		return uuid.Nil, err
	}
	interviewID, err := createInterviewRow(ctx, q, p.Type, &profile.ID, nil, p.AvatarID, p.VoiceID, p.StartKey, p.FocusItemID)
	if err != nil {
		return uuid.Nil, err
	}
	if err := insertQuestions(ctx, q, interviewID, questions); err != nil {
		return uuid.Nil, err
	}
	effectivePracticeCoins, err := resolvePracticeCoins(ctx, tx, p.CandidateID, p.PracticeCoins)
	if err != nil {
		return uuid.Nil, err
	}
	if effectivePracticeCoins > 0 {
		description := fmt.Sprintf("Practice interview %s", interviewID)
		if err := ledger.Debit(ctx, tx, p.CandidateID, effectivePracticeCoins, description); err != nil {
			return uuid.Nil, err
		}
	}
	return interviewID, nil
}

type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// resolvePracticeCoins applies any per-Candidate practice price override from user_configs.
// Only pgx.ErrNoRows falls back to the default; any other query error is propagated so an aborted
// transaction is never silently masked.
func resolvePracticeCoins(ctx context.Context, q rowQuerier, candidateID uuid.UUID, fallback int32) (int32, error) {
	if q == nil || candidateID == uuid.Nil {
		return fallback, nil
	}
	var overridePrice *int32
	err := q.QueryRow(ctx, `SELECT practice_price_coins FROM public.user_configs WHERE user_id = $1`, candidateID).Scan(&overridePrice)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return fallback, nil
		}
		return 0, internal(err)
	}
	if overridePrice != nil {
		return *overridePrice, nil
	}
	return fallback, nil
}

// startRecruitment creates a recruitment session for an interview_eligible Application inside its
// deadline. It returns the existing session, with created false, when one is already there. The posting
// lock is taken first, so two starts for one posting queue up and the second finds the first's session.
func startRecruitment(ctx context.Context, q *Queries, random domain.RandomSource, p domain.CreateParams) (uuid.UUID, bool, error) {
	postingID, err := q.GetApplicationPosting(ctx, GetApplicationPostingParams{ID: *p.ApplicationID, CandidateID: p.CandidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, domain.ErrApplicationNotFound
	}
	if err != nil {
		return uuid.Nil, false, internal(err)
	}
	posting, err := q.LockPostingForInterview(ctx, postingID)
	if err != nil {
		return uuid.Nil, false, internal(err)
	}
	application, err := q.GetApplicationForInterview(ctx, GetApplicationForInterviewParams{
		ID: *p.ApplicationID, CandidateID: p.CandidateID, JobPostingID: postingID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, domain.ErrApplicationNotFound
	}
	if err != nil {
		return uuid.Nil, false, internal(err)
	}
	existing, err := q.FindInterviewByApplication(ctx, p.ApplicationID)
	if err == nil {
		return existing, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, internal(err)
	}
	consumed, err := q.CountConsumedInterviews(ctx, postingID)
	if err != nil {
		return uuid.Nil, false, internal(err)
	}
	if err := domain.CheckRecruitmentStart(application.Status, application.WithinDeadline, posting.InterviewSlot, consumed); err != nil {
		return uuid.Nil, false, err
	}
	active, err := q.ListPostingActiveMetrics(ctx, postingID)
	if err != nil {
		return uuid.Nil, false, internal(err)
	}
	questions, err := recruitmentQuestions(ctx, q, posting.JdID, active, posting.TargetQuestionCount)
	if err != nil {
		return uuid.Nil, false, err
	}
	// The posting's interviewer and voice are fixed by the Recruiter; the Candidate cannot override them
	// (the service rejects a request that names its own).
	interviewID, err := createInterviewRow(ctx, q, p.Type, nil, p.ApplicationID, posting.RequiredAvatarID, posting.RequiredVoiceID, nil, nil)
	if err != nil {
		return uuid.Nil, false, err
	}
	if err := insertQuestions(ctx, q, interviewID, questions); err != nil {
		return uuid.Nil, false, err
	}
	return interviewID, true, nil
}

// practiceQuestions picks the core questions of a practice start, under the profile's practice start lock.
//
// General practice (focus nil) draws from the whole bank and prefers questions the Candidate has no valid
// result for, in topics that are not achieved yet. Focused practice draws only from the questions of that
// topic, which must belong to the profile and have a ready Roadmap, and never from another topic: a topic with
// fewer questions than the limit is refused (the caller tops it up before it charges). Both keep the Barem
// metric cover ahead of the preference and never refuse for coverage.
func practiceQuestions(ctx context.Context, q *Queries, random domain.RandomSource, profileID, jdID uuid.UUID, active []uuid.UUID, limit int32, focus *uuid.UUID) ([]uuid.UUID, error) {
	if focus != nil {
		topic, err := q.GetFocusTopic(ctx, GetFocusTopicParams{ItemID: *focus, RoleProfileID: profileID})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperror.New(apperror.CodeValidation, "focus_item_id is not a topic of this role profile")
		}
		if err != nil {
			return nil, internal(err)
		}
		if topic.GenerationStatus != string(roadmapdomain.StatusReady) {
			return nil, domain.ErrRoadmapNotReady
		}
	}
	rows, err := q.ListRoadmapBank(ctx, jdID)
	if err != nil {
		return nil, internal(err)
	}
	evidence, err := q.ListProfileRoadmapEvidence(ctx, &profileID)
	if err != nil {
		return nil, internal(err)
	}
	assessed := make(map[uuid.UUID]bool, len(evidence))
	byTopic := make(map[uuid.UUID][]roadmapdomain.Evidence)
	for _, row := range evidence {
		assessed[row.CoreQuestionID] = true
		byTopic[row.ItemID] = append(byTopic[row.ItemID], roadmapdomain.Evidence{CoreQuestionID: row.CoreQuestionID,
			InterviewID: row.InterviewID, Position: row.QuestionPosition, Score: row.Score, EventTime: row.CompletedAt.Time})
	}
	bank := make([]domain.RoadmapBankQuestion, 0, len(rows))
	for _, row := range rows {
		bank = append(bank, domain.RoadmapBankQuestion{SamplingQuestion: domain.SamplingQuestion{ID: row.ID, Metrics: row.MetricIds},
			TopicID: row.RoadmapItemID, Assessed: assessed[row.ID]})
	}
	if focus != nil {
		bank = domain.FocusedBank(bank, *focus)
		if len(bank) < int(limit) {
			// Not enough questions of this topic: never borrow from another topic to reach the limit.
			return nil, domain.ErrQuestionBankNotReady
		}
		return domain.SampleQuestionsPreferring(domain.SamplingQuestions(bank), domain.FocusedRanks(bank), active, int(limit), random)
	}
	achieved := make(map[uuid.UUID]bool, len(byTopic))
	for topic, topicEvidence := range byTopic {
		score, scoreErr := roadmapdomain.ScoreTopic(topicEvidence)
		if scoreErr != nil {
			return nil, internal(scoreErr)
		}
		achieved[topic] = score.Status == roadmapdomain.TopicAchieved
	}
	return domain.SampleQuestionsPreferring(domain.SamplingQuestions(bank), domain.GeneralPracticeRanks(bank, achieved), active, int(limit), random)
}

// recruitmentQuestions returns the core questions of the posting's interview in deterministic order (no
// random sampling): the whole bank, or the posting's question target out of a larger bank. Every candidate
// interviewing for the posting is asked the same ones, and they cover every active evaluation metric.
func recruitmentQuestions(ctx context.Context, q *Queries, jdID uuid.UUID, active []uuid.UUID, target *int32) ([]uuid.UUID, error) {
	rows, err := q.ListBankQuestions(ctx, jdID)
	if err != nil {
		return nil, internal(err)
	}
	if len(rows) == 0 {
		return nil, domain.ErrQuestionBankNotReady
	}
	bank := make([]domain.SamplingQuestion, 0, len(rows))
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		bank = append(bank, domain.SamplingQuestion{ID: row.ID, Metrics: row.MetricIds})
		ids = append(ids, row.ID)
	}
	// The same verdict the submission and Admin review use, so a posting that passed them can be started.
	// In particular a bank without any rubric passes.
	coverage, err := evaluationdomain.CheckCoverage(bank, active, len(bank))
	if err != nil {
		return nil, internal(err)
	}
	if !coverage.Passes {
		return nil, domain.ErrQuestionCoverageInsufficient
	}
	if target != nil && *target > 0 && int(*target) < len(ids) {
		return domain.FixedQuestions(bank, active, int(*target))
	}
	return ids, nil
}

// checkReferences checks that a chosen avatar and voice exist. Defaults from the posting go through the
// same check, which keeps the rule in one place.
func checkPracticeReferences(ctx context.Context, q *Queries, candidateID uuid.UUID, avatarID, voiceID *uuid.UUID) error {
	if avatarID != nil {
		found, err := q.AvatarOwnedBy(ctx, AvatarOwnedByParams{ID: *avatarID, UserID: candidateID})
		if err != nil {
			return internal(err)
		}
		if !found {
			return apperror.New(apperror.CodeValidation, "avatar not found")
		}
	}
	if voiceID != nil {
		found, err := q.VoiceActive(ctx, *voiceID)
		if err != nil {
			return internal(err)
		}
		if !found {
			return apperror.New(apperror.CodeValidation, "voice not found")
		}
	}
	return nil
}

func createInterviewRow(ctx context.Context, q *Queries, interviewType domain.Type, roleProfileID, applicationID, avatarID, voiceID *uuid.UUID, startKey *string, focusItemID *uuid.UUID) (uuid.UUID, error) {
	id, err := q.InsertInterview(ctx, InsertInterviewParams{
		RoleProfileID: roleProfileID, InterviewType: string(interviewType), ApplicationID: applicationID,
		AvatarID: avatarID, VoiceID: voiceID, StartKey: startKey, FocusItemID: focusItemID,
	})
	if err != nil {
		return uuid.Nil, internal(err)
	}
	return id, nil
}

// insertQuestions stores the sampled questions as positions 1..n in the order the sampler returned them.
func insertQuestions(ctx context.Context, q *Queries, interviewID uuid.UUID, questions []uuid.UUID) error {
	for i, id := range questions {
		err := q.InsertInterviewQuestion(ctx, InsertInterviewQuestionParams{
			InterviewID: interviewID, Position: int32(i + 1), CoreQuestionID: id,
		})
		if err != nil {
			return internal(err)
		}
	}
	return nil
}

// lockOwnedInterview locks the session row and reads its header. Another Candidate's session is not
// found. The caller holds the lock until its transaction ends.
func lockSession(ctx context.Context, q *Queries, candidateID, id uuid.UUID) (GetOwnedInterviewRow, error) {
	if _, err := q.LockOwnedInterview(ctx, LockOwnedInterviewParams{ID: id, CandidateID: candidateID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return GetOwnedInterviewRow{}, domain.ErrInterviewNotFound
		}
		return GetOwnedInterviewRow{}, internal(err)
	}
	row, err := q.GetOwnedInterview(ctx, GetOwnedInterviewParams{ID: id, CandidateID: candidateID})
	if err != nil {
		return GetOwnedInterviewRow{}, internal(err)
	}
	return row, nil
}

func readTurns(ctx context.Context, q *Queries, id uuid.UUID) (int32, []domain.Turn, error) {
	questionCount, err := q.CountInterviewQuestions(ctx, id)
	if err != nil {
		return 0, nil, internal(err)
	}
	turns, err := listTurns(ctx, q, id)
	if err != nil {
		return 0, nil, err
	}
	return int32(questionCount), turns, nil
}

func listTurns(ctx context.Context, q *Queries, id uuid.UUID) ([]domain.Turn, error) {
	rows, err := q.ListInterviewTurns(ctx, id)
	if err != nil {
		return nil, internal(err)
	}
	turns := make([]domain.Turn, 0, len(rows))
	for _, row := range rows {
		turns = append(turns, domain.Turn{
			Position: row.Position, QuestionNumber: row.QuestionNumber, Kind: domain.TurnKind(row.Kind),
			Question: row.Question, Answer: row.Answer, Skipped: row.Skipped,
		})
	}
	return turns, nil
}

// TurnCoreQuestions returns every stored turn of a session in conversation order with the core question it
// belongs to (domain.TurnCoreQuestion). A session answers its assigned core questions in order, so the n-th core
// turn belongs to interview_questions position n and a follow-up to the core question before it. Follow-ups
// that were asked but never answered are not stored and leave no gap. It reads the stored rows only and is
// not scoped to a Candidate: it serves grading, never a Candidate response.
func (r *Repository) TurnCoreQuestions(ctx context.Context, interviewID uuid.UUID) ([]domain.TurnCoreQuestion, error) {
	rows, err := r.queries.ListTurnCoreQuestions(ctx, interviewID)
	if err != nil {
		return nil, internal(err)
	}
	turns := make([]domain.TurnCoreQuestion, 0, len(rows))
	for _, row := range rows {
		turns = append(turns, domain.TurnCoreQuestion{
			Position: row.Position, QuestionNumber: row.QuestionNumber,
			Kind: domain.TurnKind(row.Kind), CoreQuestionID: row.CoreQuestionID,
		})
	}
	return turns, nil
}

// readSession builds the full session from the rows, including the turns and the current question. The
// service decides what the Candidate sees.
func readSession(ctx context.Context, q *Queries, candidateID, id uuid.UUID) (domain.Session, error) {
	row, err := q.GetOwnedInterview(ctx, GetOwnedInterviewParams{ID: id, CandidateID: candidateID})
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Session{}, domain.ErrInterviewNotFound
	}
	if err != nil {
		return domain.Session{}, internal(err)
	}
	questionCount, turns, err := readTurns(ctx, q, id)
	if err != nil {
		return domain.Session{}, err
	}
	session := domain.Session{
		ID: row.ID, Type: domain.Type(row.Type), RoleProfileID: row.RoleProfileID,
		ApplicationID: row.ApplicationID, AvatarID: row.AvatarID, VoiceID: row.VoiceID, FocusItemID: row.FocusItemID,
		StartedAt: row.StartedAt.Time, CompletedAt: timePtr(row.CompletedAt),
		EndReason:        (*domain.EndReason)(row.EndReason),
		EvaluationStatus: domain.EvaluationStatus(row.EvaluationStatus),
		QuestionCount:    questionCount, AnsweredCount: domain.AnsweredCore(turns), AnsweredTurns: int32(len(turns)), Turns: &turns,
		TimeLimitMinutes: row.TimeLimitMinutes, Deadline: domain.SessionDeadline(row.TimeLimitMinutes, timePtr(row.FirstAskedAt), timePtr(row.WindowEndsAt)),
		EarlyStopRun: row.EarlyStopRun,
	}
	if row.CompletedAt.Valid {
		return session, nil
	}
	if !row.AcceptsInterview {
		session.WindowClosed = true
		return session, nil
	}
	slot, ok := domain.NextCore(turns, questionCount)
	if !ok {
		return session, nil
	}
	question, err := q.GetInterviewQuestion(ctx, GetInterviewQuestionParams{InterviewID: id, Position: slot.QuestionNumber})
	if err != nil {
		return domain.Session{}, internal(err)
	}
	session.CurrentQuestion = &domain.CurrentQuestion{Position: slot.Position, QuestionNumber: slot.QuestionNumber, Content: question.Content}
	return session, nil
}

// internal keeps AppErrors raised inside a transaction and maps anything else, such as a failed begin or
// commit, to an internal error.
func internal(err error) error {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return err
	}
	return apperror.Wrap(apperror.CodeInternal, "interview persistence failed", err)
}

func timePtr(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	t := value.Time
	return &t
}

// requireEndable is requireOpenWindow for ending a session: a window that closed on a session with stored
// answers still lets it end, so the answers are evaluated instead of being lost.
func requireEndable(ctx context.Context, q *Queries, applicationID *uuid.UUID, interviewID uuid.UUID) error {
	err := requireOpenWindow(ctx, q, applicationID)
	if !errors.Is(err, domain.ErrApplicationNotEligible) {
		return err
	}
	closable, queryErr := q.SessionClosableAfterWindow(ctx, interviewID)
	if queryErr != nil {
		return internal(queryErr)
	}
	if !closable {
		return err
	}
	return nil
}

// requireOpenWindow refuses a recruitment session whose Application was decided or rejected, or whose
// interview deadline has passed. A practice session has no Application and is never refused.
func requireOpenWindow(ctx context.Context, q *Queries, applicationID *uuid.UUID) error {
	if applicationID == nil {
		return nil
	}
	open, err := q.ApplicationAcceptsInterview(ctx, *applicationID)
	if err != nil {
		return internal(err)
	}
	if !open {
		return domain.ErrApplicationNotEligible
	}
	return nil
}
