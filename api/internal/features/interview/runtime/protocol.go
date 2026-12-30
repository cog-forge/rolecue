// Package runtime is the live interview engine (KAN-52). It drives one interview session over a
// WebSocket: it delivers the interviewer's turns with synthesized speech, takes the Candidate's answers,
// transcribes them and stores them through the interview service, and completes the session. The wire
// contract is docs/interview-ws-protocol.md; this file mirrors it.
package runtime

import (
	"encoding/json"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
)

// Subprotocol is the WebSocket subprotocol of protocol version 1. A client must offer it.
const Subprotocol = "rolecue.interview.v1"

// ProtocolVersion is the v field of every message.
const ProtocolVersion = 1

// Limits of the protocol. docs/interview-ws-protocol.md §6 explains each value.
const (
	MaxMessageBytes     = 512 << 10
	MaxAudioChunkBytes  = 256 << 10
	MaxAnswerAudioBytes = 4 << 20
	MaxAnswerChunks     = 1024
	MaxInterviewerAudio = 3 << 20
	// MaxAnswerDuration is the longest spoken answer (product rule, 2026-10-30). The client stops
	// recording at this length; the server rejects a transcript whose Duration exceeds it plus
	// answerDurationGrace, which absorbs recorder start and stop jitter.
	MaxAnswerDuration    = 3 * time.Minute
	answerDurationGrace  = 5 * time.Second
	maxProtocolErrors    = 8
	rememberedCommandIDs = 256
	pingInterval         = 25 * time.Second
	pongWait             = 60 * time.Second
	writeTimeout         = 10 * time.Second
	verifyTimeout        = 10 * time.Second
	streamRetention      = 30 * time.Minute
	persistTimeout       = 30 * time.Second
	synthesisTimeout     = 20 * time.Second
	defaultSTTTimeout    = 30 * time.Second
	maxCommandIDLength   = 64
	closeReasonMaxBytes  = 120
)

// State is the server state of a live session. The server announces every change.
type State string

const (
	StateInterviewerSpeaking State = "interviewer_speaking"
	StateListening           State = "listening"
	StateProcessing          State = "processing"
	StateTransitioning       State = "transitioning"
	// StateCompleted is the end, however the session ended (docs/interview-ws-protocol.md §3.1). There
	// is no pause state: leaving ends the interview.
	StateCompleted State = "completed"
)

// Server message types.
const (
	TypeSessionSync      = "session.sync"
	TypeState            = "state"
	TypeInterviewerTurn  = "interviewer.turn"
	TypeAnswerAccepted   = "answer.accepted"
	TypeSessionCompleted = "session.completed"
	TypeAck              = "ack"
	TypeError            = "error"
	TypePong             = "pong"
	// TypeInterviewerRepeat is the open question said again, as asked with repeat.
	TypeInterviewerRepeat = "interviewer.repeat"
	// TypeInterviewerNudge is a short line over silence, as asked with nudge (KAN-411).
	TypeInterviewerNudge = "interviewer.nudge"
	// TypeInterviewerClarify is the open question explained, as asked with clarify (KAN-414).
	TypeInterviewerClarify = "interviewer.clarify"
	// TypeAnswerDraft is the transcribed answer the Candidate reviews before it is stored (KAN-389).
	TypeAnswerDraft = "answer.draft"
)

// Client message types.
const (
	TypeTurnPlayed  = "turn.played"
	TypeAnswerAudio = "answer.audio"
	TypeAnswerText  = "answer.text"
	TypePing        = "ping"
	// TypeReady ends the opening greeting: the Candidate is ready for the first question.
	TypeReady = "ready"
	// TypeRepeat asks for the open question to be said again.
	TypeRepeat = "repeat"
	// TypeNudge asks for a silence prompt or device reminder.
	TypeNudge = "nudge"
	// TypeClarify asks for the open question to be explained (KAN-414).
	TypeClarify = "clarify"
	// TypeAnswerConfirm stores the reviewed draft as the answer.
	TypeAnswerConfirm = "answer.confirm"
	// TypeAnswerSkip passes the open question on purpose (KAN-410).
	TypeAnswerSkip = "answer.skip"
)

// How a recording applies to an open draft (AnswerAudio.Mode); empty means ModeReplace.
const (
	ModeReplace = "replace"
	ModeAppend  = "append"
)

// Close codes besides the standard ones (1000, 1001, 1009, 1011).
const (
	CloseProtocolViolation = 4000
	CloseSuperseded        = 4001
	CloseSessionInvalid    = 4002
	CloseNotEligible       = 4003
)

// Error codes of the error message that are not service codes. Service errors keep their apperror code
// (APPLICATION_NOT_ELIGIBLE, INTERVIEW_TURN_CONFLICT, VALIDATION_ERROR, INTERNAL_ERROR).
const (
	CodeProtocolError          = "PROTOCOL_ERROR"
	CodeInvalidState           = "INVALID_STATE"
	CodeAudioFormatUnsupported = "AUDIO_FORMAT_UNSUPPORTED"
	CodeAudioTooLarge          = "AUDIO_TOO_LARGE"
	CodeAudioChunkOrder        = "AUDIO_CHUNK_ORDER"
	CodeSTTNoSpeech            = "STT_NO_SPEECH"
	CodeSTTFailed              = "STT_FAILED"
	CodeAnswerTooLong          = "ANSWER_TOO_LONG"
	CodeRateLimited            = "RATE_LIMITED"
	CodeDraftOutOfDate         = "DRAFT_OUT_OF_DATE"
)

// Audio status of an interviewer turn.
const (
	AudioReady       = "ready"
	AudioUnavailable = "unavailable"
	AudioNoVoice     = "no_voice"
)

// ServerMessage is the envelope of every server message.
type ServerMessage struct {
	V       int    `json:"v"`
	Stream  string `json:"stream"`
	Seq     int64  `json:"seq"`
	Type    string `json:"type"`
	ReplyTo string `json:"reply_to,omitempty"`
	Data    any    `json:"data"`
}

// ClientMessage is the envelope of every client message. Data is decoded per type.
type ClientMessage struct {
	V    int             `json:"v"`
	ID   string          `json:"id,omitempty"`
	Type string          `json:"type"`
	Data json.RawMessage `json:"data"`
}

// SessionSync opens every connection with the full state. QuestionCount counts core questions;
// AnsweredCount every stored answer (follow-ups included), the last answered position. QuestionNumber is
// the core question the open turn belongs to, for progress; nil like Position when no turn is open.
// TimeLimitSeconds is the interview time limit of a recruitment session whose posting sets one, nil
// otherwise (practice never has one). Deadline is when that time runs out, an RFC 3339 UTC time decided by
// the server: nil without a limit and until the first question is delivered, which starts the clock. A
// client shows the time left as Deadline minus its clock corrected by ServerTime; the server ends the
// session at the first turn boundary at or after Deadline, never during an answer.
type SessionSync struct {
	SessionID        string  `json:"session_id"`
	SessionType      string  `json:"session_type"`
	State            State   `json:"state"`
	QuestionCount    int32   `json:"question_count"`
	AnsweredCount    int32   `json:"answered_count"`
	Position         *int32  `json:"position"`
	QuestionNumber   *int32  `json:"question_number"`
	Resumed          bool    `json:"resumed"`
	RestoredQuestion bool    `json:"restored_question,omitempty"`
	EvaluationStatus *string `json:"evaluation_status"`
	ServerTime       string  `json:"server_time"`
	TimeLimitSeconds *int32  `json:"time_limit_seconds"`
	Deadline         *string `json:"deadline"`
	// VoiceInterrupt is true when the Candidate may interrupt the interviewer by voice (KAN-419): practice, the
	// Admin switch on and Voice Live configured.
	VoiceInterrupt bool `json:"voice_interrupt"`
}

// StateChange announces a server state.
type StateChange struct {
	State    State  `json:"state"`
	Position *int32 `json:"position"`
}

// TurnAudio is the synthesized speech of a turn, inline.
type TurnAudio struct {
	MimeType string `json:"mime_type"`
	Data     []byte `json:"data"`
}

// Viseme is one mouth shape at an offset from the audio start.
type Viseme struct {
	OffsetMs int `json:"offset_ms"`
	ID       int `json:"id"`
}

// BlendShapeFrame is one frame of facial blend-shape values (KAN-248).
type BlendShapeFrame struct {
	OffsetMs int       `json:"offset_ms"`
	Values   []float64 `json:"values"`
}

// WordTiming is one spoken word with its timing (KAN-248).
type WordTiming struct {
	OffsetMs   int    `json:"offset_ms"`
	DurationMs int    `json:"duration_ms"`
	Text       string `json:"text"`
}

// Cue is a bounded emotion or gesture cue (KAN-250).
type Cue struct {
	OffsetMs int    `json:"offset_ms"`
	Kind     string `json:"kind"`
	Name     string `json:"name"`
}

// InterviewerTurn is one question as the interviewer performs it. Position is its place in the
// conversation (the number its answer names); QuestionNumber the core question it belongs to, 1..
// QuestionCount, which a follow-up shares with its core question. The opening greeting is kind greeting
// at position 0 and question number 0: it takes no answer and ends with a ready command. The closing line (KAN-415) is
// kind closing at position answered turns + 1 and question number 0: it takes no answer and is sent just
// before the end of the session (see closing.go). The arrays are always present, empty
// when there is nothing to perform, so the client schema never changes shape.
type InterviewerTurn struct {
	Position       int32             `json:"position"`
	QuestionNumber int32             `json:"question_number"`
	Kind           string            `json:"kind"`
	QuestionCount  int32             `json:"question_count"`
	Text           string            `json:"text"`
	Audio          *TurnAudio        `json:"audio"`
	AudioStatus    string            `json:"audio_status"`
	Visemes        []Viseme          `json:"visemes"`
	BlendShapes    []BlendShapeFrame `json:"blend_shapes"`
	Words          []WordTiming      `json:"words"`
	Cues           []Cue             `json:"cues"`
	// Deadline is the session's time limit deadline as in SessionSync. The first question sets it, so a
	// client learns it with the turn that started the clock.
	Deadline *string `json:"deadline"`
	// Reverse is set on a turn of kind reverse (KAN-416): which of the Candidate's questions it invites and
	// whether it is the last reply, after which the session completes once the turn is played.
	Reverse *TurnReverse `json:"reverse,omitempty"`
}

// TurnReverse describes a reverse-question turn: Index is the number of the question it invites, 1..Limit.
type TurnReverse struct {
	Index int  `json:"index"`
	Limit int  `json:"limit"`
	Final bool `json:"final"`
}

// AnswerAccepted confirms a stored answer. Transcript is the Candidate's own answer as stored, set for
// practice and recruitment sessions alike. A duplicate carries none.
type AnswerAccepted struct {
	Position      int32   `json:"position"`
	AnsweredCount int32   `json:"answered_count"`
	Duplicate     bool    `json:"duplicate"`
	Transcript    *string `json:"transcript,omitempty"`
	// Skipped is true when the acknowledged command was a skip.
	Skipped bool `json:"skipped,omitempty"`
	// Reverse is true when the acknowledged answer was a reverse question (KAN-416): it is never stored as an
	// answer, so AnsweredCount does not move.
	Reverse bool `json:"reverse,omitempty"`
}

// SessionCompleted ends the interview; the server closes with 1000 after it. EndReason is how it ended:
// completed, left, abandoned or timed_out (the time limit ran out; the answers given were saved and are
// evaluated). It is nil only for a session ended before reasons were recorded.
type SessionCompleted struct {
	EvaluationStatus string  `json:"evaluation_status"`
	EndReason        *string `json:"end_reason"`
}

// Ack answers a repeated command id.
type Ack struct {
	Duplicate bool `json:"duplicate"`
}

// ErrorData is the error message. Fatal errors are followed by a close.
type ErrorData struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	Retryable bool   `json:"retryable"`
	Fatal     bool   `json:"fatal"`
}

// Repeat asks for the open question at the position to be said again.
type Repeat struct {
	Position int32 `json:"position"`
}

// Clarify asks for the open question at the position to be explained: the Candidate did not understand it.
type Clarify struct {
	Position int32 `json:"position"`
	// Ask is what the Candidate said when they interrupted by voice (KAN-419): optional, 1 to
	// domain.MaxClarifyAskRunes characters after trimming, used only by a practice rephrasing.
	Ask string `json:"ask,omitempty"`
}

// validAsk is true for no ask, or one of 1 to domain.MaxClarifyAskRunes characters after trimming. A present but
// blank ask is refused: omitempty sends none.
func (c Clarify) validAsk() bool {
	if c.Ask == "" {
		return true
	}
	n := utf8.RuneCountInString(strings.TrimSpace(c.Ask))
	return n > 0 && n <= domain.MaxClarifyAskRunes
}

// InterviewerClarify is that explanation, spoken like a turn. Position, QuestionNumber and Kind are the open
// question's, Text is the lead-in and the words. Mode says where the words come from: rephrased (practice,
// a model rephrasing), approved (recruitment, the explanation the recruiter approved) or original (the
// question again, word for word).
type InterviewerClarify struct {
	InterviewerTurn
	Mode      string `json:"mode"`
	Reason    string `json:"reason,omitempty"`
	Remaining *int   `json:"remaining,omitempty"`
}

// Nudge asks for a silence prompt (empty reason) or a fixed device reminder.
type Nudge struct {
	Reason   string `json:"reason,omitempty"`
	Position int32  `json:"position"`
}

// InterviewerNudge is that line, spoken like a turn. Position, QuestionNumber and Kind are the open
// question's, Text is the line alone. Attempt counts from 1 per question for silence, per session for devices.
type InterviewerNudge struct {
	InterviewerTurn
	Attempt int `json:"attempt"`
}

// TurnPlayed reports that the interviewer turn finished playing.
type TurnPlayed struct {
	Position int32 `json:"position"`
}

// AnswerAudio is one chunk of a recorded answer. Every chunk of one answer shares the message id. Mode and
// BaseTake are read on chunk 0: how the recording applies to the open draft, and the draft's take it builds
// on (0 without one), which makes a resent recording harmless.
type AnswerAudio struct {
	Position int32  `json:"position"`
	Chunk    int    `json:"chunk"`
	Final    bool   `json:"final"`
	MimeType string `json:"mime_type,omitempty"`
	Audio    []byte `json:"audio"`
	Mode     string `json:"mode,omitempty"`
	BaseTake int32  `json:"base_take,omitempty"`
	// BaseText is the draft as the Candidate edited it, which an appended recording builds on.
	BaseText         string `json:"base_text,omitempty"`
	ClientThinkingMs *int32 `json:"client_thinking_ms,omitempty"`
	WasHeld          bool   `json:"was_held,omitempty"`
}

// AnswerConfirm stores the draft the Candidate reviewed: the one of this position at this take. Text is the
// transcript as they edited it; without it the transcript is stored as it was heard.
type AnswerConfirm struct {
	Position int32  `json:"position"`
	Take     int32  `json:"take"`
	Text     string `json:"text,omitempty"`
}

// AnswerDraft is a spoken answer as transcribed, not stored as an answer yet. Take numbers its recordings
// and DurationMs the length of its speech (0 when unknown).
type AnswerDraft struct {
	Position      int32  `json:"position"`
	Transcript    string `json:"transcript"`
	Take          int32  `json:"take"`
	DurationMs    int64  `json:"duration_ms"`
	LowConfidence bool   `json:"low_confidence,omitempty"`
}

// AnswerSkip passes the open question at the position: no answer is stored and no follow-up is asked.
type AnswerSkip struct {
	Position int32 `json:"position"`
}

// AnswerText is a typed answer.
type AnswerText struct {
	Position         int32  `json:"position"`
	Text             string `json:"text"`
	ClientThinkingMs *int32 `json:"client_thinking_ms,omitempty"`
	WasHeld          bool   `json:"was_held,omitempty"`
}

// empty is the data of a message that carries none.
type empty struct{}

// TypeReverseDone is the Candidate's "No more questions" in the reverse-question phase (KAN-416).
const TypeReverseDone = "reverse.done"

// ReverseDone ends the reverse-question phase at the open reverse turn's position; the session completes.
type ReverseDone struct {
	Position int32 `json:"position"`
}
