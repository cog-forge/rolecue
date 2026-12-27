package runtime

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"math/rand/v2"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/stt"
	"github.com/cog-forge/rolecue/api/internal/pkg/tts"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// Sessions is the part of the interview service the engine drives. The service owns every rule:
// ownership, the turn order, the recruitment window and completion. The engine never charges and never
// consumes a slot: those happen only when the session is started over REST.
type Sessions interface {
	Get(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, error)
	Deliver(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Delivery, error)
	// Peek reads the turn boundary like Deliver without delivering: the time limit's clock does not start.
	Peek(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Delivery, error)
	// EndIfTimeUp ends a session whose time limit ran out and reports whether it is ended.
	EndIfTimeUp(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (bool, error)
	AppendTurn(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, position int32, answer string) (domain.Session, error)
	// SaveDraft keeps a transcribed recording of the open question for review; ConfirmDraft stores the
	// reviewed draft as the answer (KAN-389).
	SaveDraft(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion, take domain.Take) (domain.AnswerDraft, error)
	ConfirmDraft(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, reviewed domain.AnswerDraft) (domain.Session, error)
	// Skip stores that the Candidate passed the open question; MarkSTTFailed that a recording of a core
	// question could not be turned into text (KAN-410).
	Skip(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion) (domain.Session, error)
	MarkSTTFailed(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, questionNumber int32) error
	Complete(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Session, error)
	// FollowUp decides after a new answer whether a follow-up is asked next; the Delivery has no
	// Question when none is. AppendFollowUp stores the answer to a follow-up this engine asked.
	FollowUp(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID) (domain.Delivery, error)
	AppendFollowUp(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, followUp domain.AskedQuestion, answer string) (domain.Session, error)
}

// Clarifier is the optional part of the sessions service that answers a clarify command (KAN-414). It is a
// separate interface so that Sessions, and the fakes of the other lanes, keep their shape. Sessions that do not
// implement it answer every clarify with the original question.
type Clarifier interface {
	Clarify(ctx context.Context, candidateID uuid.UUID, role string, id uuid.UUID, question domain.AskedQuestion, ask string) (domain.Clarification, error)
}

// Participant is the authenticated Candidate and the session one socket is bound to.
type Participant struct {
	CandidateID uuid.UUID
	Role        string
	SessionID   uuid.UUID
	// Verify re-checks the login behind the socket. The engine calls it every RevalidateInterval and
	// closes the socket when it returns ErrSessionInvalid. Nil turns the re-check off.
	Verify func(ctx context.Context) error
}

// Settings tune the engine. STTTimeout bounds one transcription (zero uses 30s); CacheEntries is the
// size of the synthesis cache (zero disables it). RevalidateInterval is how often an open socket's login
// is re-verified (zero uses 60s). MessageRate and MessageBurst are the per-socket token bucket for
// incoming messages, per second and at once (zero uses 20 and 60).
type Settings struct {
	STTTimeout             time.Duration
	STTConfidenceThreshold float64
	CacheEntries           int
	RevalidateInterval     time.Duration
	MessageRate            float64
	MessageBurst           int
	// Greeting opens a session that has no answer yet with the interviewer's greeting, and waits for the
	// Candidate's ready before the first question.
	Greeting bool
	// Reactions makes the interviewer say a short fixed line (domain.PickReaction) before the turn that
	// follows a new answer.
	Reactions bool
	// Closing makes the interviewer say a closing line (KAN-415) when an answer ends the session as completed,
	// timed_out or stopped_early, before session.completed.
	Closing bool
	// VoiceInterrupt reports whether practice Candidates may interrupt by voice right now (KAN-419): the Admin
	// switch and a configured Voice Live. Read once per connection, so a change reaches the next one. Nil is off.
	VoiceInterrupt func(ctx context.Context) bool
}

// turnTimeout bounds one answer turn: storing the answer plus (for a spoken answer) its transcription, then
// the decision and synthesis of the next turn.
func (e *Engine) turnTimeout() time.Duration { return e.sttTimeout + persistTimeout }

// Engine runs live interview sockets. One Engine serves every session of the process.
type Engine struct {
	sessions               Sessions
	clarifier              Clarifier
	synthesizer            tts.Synthesizer
	transcriber            Transcriber
	hub                    *Hub
	cache                  *synthesisCache
	sttTimeout             time.Duration
	sttConfidenceThreshold float64

	revalidateEvery time.Duration
	messageRate     float64
	messageBurst    int
	greeting        bool
	reactions       bool
	closing         bool
	voiceInterrupt  func(ctx context.Context) bool
	// intn is the random source of the reaction lines; tests replace it.
	intn func(n int) int
	now  func() time.Time
}

// NewEngine wires the engine. Every dependency is required.
func NewEngine(sessions Sessions, synthesizer tts.Synthesizer, transcriber Transcriber, hub *Hub, settings Settings) (*Engine, error) {
	if sessions == nil || synthesizer == nil || transcriber == nil || hub == nil {
		return nil, errors.New("live interview engine needs sessions, a synthesizer, a transcriber and a hub")
	}
	timeout := settings.STTTimeout
	if timeout <= 0 {
		timeout = defaultSTTTimeout
	}
	revalidate := settings.RevalidateInterval
	if revalidate <= 0 {
		revalidate = defaultRevalidateInterval
	}
	rate, burst := settings.MessageRate, settings.MessageBurst
	if rate <= 0 {
		rate = defaultMessageRate
	}
	if burst <= 0 {
		burst = defaultMessageBurst
	}
	clarifier, _ := sessions.(Clarifier)
	return &Engine{
		clarifier: clarifier,
		sessions:  sessions, synthesizer: synthesizer, transcriber: transcriber, hub: hub,
		cache: newSynthesisCache(settings.CacheEntries), sttTimeout: timeout,
		sttConfidenceThreshold: settings.STTConfidenceThreshold,
		revalidateEvery:        revalidate, messageRate: rate, messageBurst: burst, greeting: settings.Greeting, reactions: settings.Reactions, closing: settings.Closing, voiceInterrupt: settings.VoiceInterrupt, intn: rand.IntN, now: time.Now,
	}, nil
}

// Hub returns the engine's hub, so the process can shut live sockets down.
func (e *Engine) Hub() *Hub { return e.hub }

// Serve drives one upgraded socket until the interview completes, the socket drops, a newer socket of
// the same session takes over, or the API shuts down. It closes the socket before it returns.
func (e *Engine) Serve(ctx context.Context, ws *websocket.Conn, p Participant) {
	// Every AI call of this socket is billed to its interview in the usage ledger (KAN-396).
	ctx = aiusage.WithInterview(ctx, p.SessionID)
	defer func() { _ = ws.Close() }()
	if ws.Subprotocol() != Subprotocol {
		writeClose(ws, CloseProtocolViolation, "offer the "+Subprotocol+" subprotocol")
		return
	}
	l, err := e.hub.attach(p.SessionID)
	if err != nil {
		writeClose(ws, websocket.CloseGoingAway, "the server is restarting")
		return
	}
	defer e.hub.release(l)

	ctx, cancel := context.WithCancel(ctx)
	var workers sync.WaitGroup
	defer workers.Wait()
	defer cancel()

	c := &conn{
		engine: e, ws: ws, p: p, lease: l, stream: l.stream, workers: &workers, later: make(chan func()),
		log:     slog.With("interview_id", p.SessionID.String()),
		revoked: make(chan struct{}),
		limiter: newTokenBucket(e.messageRate, e.messageBurst, e.now),
		voiceOn: e.voiceInterrupt != nil && e.voiceInterrupt(ctx),
	}
	ws.SetReadLimit(MaxMessageBytes)
	incoming := make(chan inbound)
	workers.Add(2)
	go func() {
		defer workers.Done()
		c.read(ctx, incoming)
	}()
	go func() {
		defer workers.Done()
		c.keepAlive(ctx)
	}()
	c.run(ctx, incoming)
	// Unblock the reader; the deferred Close also does, but the workers are waited for first.
	_ = ws.NetConn().Close()
}

// inbound is one frame read from the socket, or the read error that ended it.
type inbound struct {
	kind int
	data []byte
	err  error
}

// conn is the state of one socket. Only the run goroutine touches it; the reader and the pinger talk to
// it through the incoming channel and the concurrency-safe control writes.
type conn struct {
	engine *Engine
	ws     *websocket.Conn
	p      Participant
	lease  *lease
	stream *sessionStream
	log    *slog.Logger

	state       State
	sessionType domain.Type
	// voiceOn is the voice interruption switch as this connection opened (KAN-419).
	voiceOn          bool
	questionCount    int32
	answered         int32
	current          *domain.AskedQuestion
	restoredQuestion bool
	// reverse is the open reverse-question turn (KAN-416), nil outside the phase; current then has kind reverse.
	reverse *domain.ReverseTurn
	// draft is the unconfirmed spoken answer to current, nil without one.
	draft *domain.AnswerDraft
	// voice is the provider voice of the open turn, kept to say it again on repeat.
	voice string
	// timeLimit and deadline are the session's interview time limit and when it runs out (nil without one).
	timeLimit      *int32
	deadline       *time.Time
	buffer         *answerBuffer
	protocolErrors int
	broken         bool

	// revoked closes when the keep-alive goroutine finds the login invalid; the run loop then closes.
	revoked     chan struct{}
	revokedOnce sync.Once
	limiter     *tokenBucket
	throttled   int

	// later takes work finished off the run goroutine back to it; workers waits for what is still running.
	later   chan func()
	workers *sync.WaitGroup
	// repeating is the repeat whose speech is being synthesized, nil without one.
	repeating *pendingRepeat
	// clarifying is the clarification being made (the model call and its speech), nil without one.
	clarifying *pendingRepeat
}

// pendingRepeat is one repeat waiting for its speech; replyTo is the newest command it answers.
type pendingRepeat struct {
	position int32
	replyTo  string
}

func (c *conn) read(ctx context.Context, out chan<- inbound) {
	_ = c.ws.SetReadDeadline(time.Now().Add(pongWait))
	c.ws.SetPongHandler(func(string) error { return c.ws.SetReadDeadline(time.Now().Add(pongWait)) })
	for {
		kind, data, err := c.ws.ReadMessage()
		if err == nil {
			_ = c.ws.SetReadDeadline(time.Now().Add(pongWait))
		}
		select {
		case out <- inbound{kind: kind, data: data, err: err}:
		case <-ctx.Done():
			return
		}
		if err != nil {
			return
		}
	}
}

// keepAlive pings the peer and, when the participant can be verified, re-checks its login on a timer.
// Authentication happens once at the upgrade, so without this a logout, ban or password reset would
// leave an open socket working until it dropped.
func (c *conn) keepAlive(ctx context.Context) {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()
	var recheck <-chan time.Time
	if c.p.Verify != nil {
		t := time.NewTicker(c.engine.revalidateEvery)
		defer t.Stop()
		recheck = t.C
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := c.ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeTimeout)); err != nil {
				return
			}
		case <-recheck:
			if c.loginRevoked(ctx) {
				c.revokedOnce.Do(func() { close(c.revoked) })
				return
			}
		}
	}
}

// loginRevoked reports whether the verifier says the login is gone. A failure of the check itself (the
// auth service is unreachable) keeps the socket: it is retried at the next interval.
func (c *conn) loginRevoked(ctx context.Context) bool {
	vctx, cancel := context.WithTimeout(ctx, verifyTimeout)
	defer cancel()
	err := c.p.Verify(vctx)
	switch {
	case err == nil:
		return false
	case errors.Is(err, ErrSessionInvalid):
		return true
	default:
		if ctx.Err() == nil {
			c.log.Warn("live interview login re-check failed; keeping the socket", "error", err)
		}
		return false
	}
}

// throttle handles a message the token bucket refused. It tells a flooding client now and then, and
// closes the socket when the flood does not stop. It reports whether the socket was closed.
func (c *conn) throttle() bool {
	c.throttled++
	if c.throttled >= maxThrottled {
		c.sendError("", CodeRateLimited, "too many messages; the connection is closed", false, true)
		c.close(websocket.ClosePolicyViolation, "message rate exceeded")
		return true
	}
	if c.throttled%throttleNoticeEvery == 1 {
		c.sendError("", CodeRateLimited, "too many messages; slow down", true, false)
	}
	return false
}

func (c *conn) run(ctx context.Context, incoming <-chan inbound) {
	if c.start(ctx) {
		return
	}
	for {
		select {
		case <-c.lease.superseded:
			c.close(CloseSuperseded, "another connection took over this interview")
			return
		case <-c.engine.hub.shutdown:
			c.close(websocket.CloseGoingAway, "the server is restarting")
			return
		case <-c.lease.ended:
			// The session ended elsewhere (the Candidate left, or it was abandoned): report it and close.
			c.endedElsewhere(ctx)
			return
		case <-c.revoked:
			c.close(CloseSessionInvalid, "the login is no longer valid")
			return
		case finish := <-c.later:
			finish()
		case in := <-incoming:
			if in.err == nil && !c.limiter.allow() {
				if c.throttle() {
					return
				}
				continue
			}
			if c.throttled > 0 {
				c.throttled--
			}
			if in.err != nil {
				// A drop keeps everything already stored; a partial recording is discarded and the
				// reconnect asks the same question again.
				if !websocket.IsCloseError(in.err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
					c.log.Info("live interview socket ended", "state", string(c.state), "error", in.err)
				}
				return
			}
			if c.handle(ctx, in) {
				return
			}
		}
	}
}

// start syncs a new socket and delivers the current turn. It reports whether the socket was closed.
func (c *conn) start(ctx context.Context) bool {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	return c.syncAndDeliver(ctx, "")
}

// syncAndDeliver reads the session at its turn boundary, sends session.sync and the current turn, or
// completes a session whose answers are all stored. The caller holds the turn lock.
func (c *conn) syncAndDeliver(ctx context.Context, replyTo string) bool {
	var delivery domain.Delivery
	var err error
	if c.engine.greeting && !c.stream.greeted {
		// The greeting may open the session: peek first, so the first question is not delivered (and the
		// time limit's clock not started) while the interviewer only greets.
		delivery, err = c.engine.sessions.Peek(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
		if _, ok := c.greeting(delivery); err == nil && !ok {
			delivery, err = c.engine.sessions.Deliver(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
		}
	} else {
		delivery, err = c.engine.sessions.Deliver(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
	}
	if err != nil {
		if codeOf(err) == apperror.CodeInterviewCompleted {
			return c.finishCompleted(ctx, replyTo)
		}
		return c.fatal(err, replyTo)
	}
	c.apply(delivery)
	if c.engine.greeting && delivery.RestoredQuestion {
		c.stream.greeted = true
	}
	if delivery.Question == nil {
		return c.reverseOrComplete(ctx, replyTo, true)
	}
	if greeting, ok := c.greeting(delivery); ok {
		// The first question waits for the Candidate's ready; the delivery is read again then.
		delivery.Question, c.current = &greeting, &greeting
	}
	turn := c.performTurn(ctx, delivery, "", "")
	if c.timeRanOut(ctx) && c.endTimedOut(ctx, replyTo, false) {
		return true
	}
	c.state = StateInterviewerSpeaking
	c.sendSync(replyTo, nil)
	c.send(TypeInterviewerTurn, "", turn)
	c.sendDraft("")
	return false
}

// timeRanOut reports whether the session's deadline passed while its next turn was prepared (a follow-up
// decision, the interviewer's speech). The service decides with its own clock; the engine only asks when
// its view of the deadline says the time may be up.
func (c *conn) timeRanOut(ctx context.Context) bool {
	return c.deadline != nil && !c.engine.now().Before(*c.deadline)
}

// endTimedOut ends a session whose time ran out before its prepared turn was sent and reports the end. It
// reports whether the socket was closed; false means the service found time left and the turn goes out.
// The closing line is said only when the end follows an answer stored on this socket (closing true): a
// connection that finds the session already ended, or ends it by connecting, just reports the end.
func (c *conn) endTimedOut(ctx context.Context, replyTo string, closing bool) bool {
	work, cancel := context.WithTimeout(context.WithoutCancel(ctx), persistTimeout)
	defer cancel()
	ended, err := c.engine.sessions.EndIfTimeUp(work, c.p.CandidateID, c.p.Role, c.p.SessionID)
	if err != nil {
		return c.fatal(err, replyTo)
	}
	if !ended {
		return false
	}
	return c.finishEnded(work, replyTo, closing)
}

// greeting is the opening line a session gets before its first question: only with the greeting on, while
// nothing is answered or drafted and the Candidate has not yet said they are ready in this stream. The
// caller holds the turn lock.
func (c *conn) greeting(d domain.Delivery) (domain.AskedQuestion, bool) {
	if !c.engine.greeting || c.stream.greeted || d.AnsweredCount != 0 || d.Question == nil || d.Draft != nil || d.RestoredQuestion {
		return domain.AskedQuestion{}, false
	}
	var about domain.GreetingContext
	if d.Greeting != nil {
		about = *d.Greeting
	}
	return domain.AskedQuestion{
		Kind: domain.TurnGreeting, Text: domain.GreetingText(d.Type, d.QuestionCount, about), AskedAt: c.engine.now(),
	}, true
}

// ready ends the greeting, while it plays or after, and asks the first question. A ready without an open
// greeting (a double click, a ready that crossed the first question) changes nothing.
func (c *conn) ready(ctx context.Context, id string) bool {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	if c.current == nil || c.current.Kind != domain.TurnGreeting ||
		(c.state != StateInterviewerSpeaking && c.state != StateListening) {
		c.send(TypeAck, id, Ack{Duplicate: true})
		return false
	}
	c.stream.accept(id)
	c.stream.greeted = true
	c.setState(StateTransitioning, id)
	return c.next(ctx, false)
}

// repeat says the open question again behind a short fixed lead-in. It changes no state and stores
// nothing, so it never counts as an answer or as activity, and it stays possible after the time limit while
// the question is open. The speech is synthesized off the run goroutine, one at a time: a repeat asked again
// meanwhile is answered by that same synthesis.
func (c *conn) repeat(ctx context.Context, id string, asked Repeat) {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	if !c.repeatable(asked.Position) {
		c.sendError(id, CodeInvalidState, "there is no open question to repeat at that position", false, false)
		return
	}
	c.stream.accept(id)
	if waiting := c.repeating; waiting != nil && waiting.position == asked.Position {
		waiting.replyTo = id
		return
	}
	pending := &pendingRepeat{position: asked.Position, replyTo: id}
	c.repeating = pending
	lead := domain.RepeatLead(c.stream.repeats)
	c.stream.repeats++
	if c.current != nil {
		c.stream.positionRepeats[c.current.Position]++
	}
	say := c.turnSpeech(domain.Delivery{
		Question: c.current, QuestionCount: c.questionCount, ProviderVoiceID: c.voice, Deadline: c.deadline,
	}, lead, domain.ReactionNeutral)
	c.offRun(ctx, func() func() {
		turn := say(ctx)
		return func() {
			if c.repeating == pending {
				c.repeating = nil
			}
			// Dropped when the question moved on: the messages that moved it told the client.
			if c.repeatable(pending.position) {
				c.send(TypeInterviewerRepeat, pending.replyTo, turn)
			}
		}
	})
}

// repeatable reports whether the question at the position is open to be said again.
func (c *conn) repeatable(position int32) bool {
	return c.current != nil && c.current.Kind != domain.TurnGreeting && c.current.Position == position &&
		(c.state == StateInterviewerSpeaking || c.state == StateListening)
}

// offRun does work off the run goroutine, then runs what it returns on it. Work must not touch c.
func (c *conn) offRun(ctx context.Context, work func() func()) {
	c.workers.Add(1)
	go func() {
		defer c.workers.Done()
		done := work()
		select {
		case c.later <- done:
		case <-ctx.Done():
		}
	}()
}

// nudge speaks a short line because the Candidate has not started answering. Like repeat it changes no state
// and stores nothing. The browser times the silence; the server only limits how often it speaks. The speech
// is synthesized off the run goroutine, so an answer sent meanwhile is not kept waiting.
func (c *conn) nudge(ctx context.Context, id string, asked Nudge) {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	phrases, device := deviceLines[asked.Reason]
	if asked.Reason != "" && !device {
		c.sendError(id, CodeProtocolError, "unknown reminder reason", false, false)
		return
	}
	count := c.stream.nudges[asked.Position]
	if device {
		count = c.stream.deviceReminders
	}
	if !c.nudgeDue(asked.Position) || count >= domain.MaxNudges {
		c.sendError(id, CodeInvalidState, "no nudge is due at that position", false, false)
		return
	}
	c.stream.accept(id)
	attempt := count + 1
	line := *c.current
	if device {
		c.stream.deviceReminders++
		line.Text = phrases[count%len(phrases)]
	} else {
		c.stream.nudges[asked.Position] = attempt
		line.Text = domain.NudgeLine(attempt, c.stream.nudgeTurns[attempt-1])
		c.stream.nudgeTurns[attempt-1]++
	}
	turn := newTurn(domain.Delivery{Question: &line, QuestionCount: c.questionCount, Deadline: c.deadline}, line.Text)
	voice, engine, log := c.voice, c.engine, c.log
	c.offRun(ctx, func() func() {
		// A reassurance is performed the same way every time, not by the question's cue rules.
		if voice != "" && engine.speak(ctx, log, voice, &turn) {
			turn.Cues = []Cue{
				{Kind: string(domain.CueEmotion), Name: domain.EmotionFriendly},
				{Kind: string(domain.CueGesture), Name: domain.GestureListen},
			}
		}
		nudge := InterviewerNudge{InterviewerTurn: turn, Attempt: attempt}
		return func() { c.sendNudge(id, nudge) }
	})
}

// nudgeDue reports whether the question at the position is open and still without a spoken answer.
func (c *conn) nudgeDue(position int32) bool {
	return c.current != nil && c.current.Kind != domain.TurnGreeting && c.current.Position == position &&
		c.state == StateListening && c.draft == nil
}

// sendNudge delivers the synthesized line unless the answer moved on meanwhile; the client learnt that from
// the messages that moved it, so nothing is said about the dropped line.
func (c *conn) sendNudge(replyTo string, nudge InterviewerNudge) {
	if c.nudgeDue(nudge.Position) {
		c.send(TypeInterviewerNudge, replyTo, nudge)
	}
}

// apply takes the session's position from a delivery.
func (c *conn) apply(d domain.Delivery) {
	c.sessionType, c.questionCount, c.answered, c.current = d.Type, d.QuestionCount, d.AnsweredCount, d.Question
	c.timeLimit, c.deadline = d.TimeLimitMinutes, d.Deadline
	c.voice = d.ProviderVoiceID
	c.draft = d.Draft
	c.restoredQuestion = d.RestoredQuestion
	c.reverse = nil
}

// handle runs one client frame. It reports whether the socket was closed.
func (c *conn) handle(ctx context.Context, in inbound) bool {
	if in.kind != websocket.TextMessage {
		return c.protocolError("", "only JSON text frames are accepted")
	}
	var msg ClientMessage
	if err := decodeStrict(in.data, &msg); err != nil || msg.V != ProtocolVersion || msg.Type == "" {
		return c.protocolError("", "malformed message or unsupported version")
	}
	if msg.ID != "" && !commandIDPattern.MatchString(msg.ID) {
		return c.protocolError("", "invalid message id")
	}
	switch msg.Type {
	case TypePing:
		if !emptyData(msg.Data) {
			return c.protocolError(msg.ID, "ping carries no data")
		}
		c.send(TypePong, msg.ID, empty{})
		return false
	case TypeTurnPlayed, TypeAnswerText, TypeAnswerAudio, TypeAnswerConfirm, TypeAnswerSkip, TypeReady, TypeRepeat, TypeNudge, TypeClarify, TypeReverseDone:
	default:
		return c.protocolError(msg.ID, "unknown message type")
	}
	if msg.ID == "" {
		return c.protocolError("", msg.Type+" needs an id")
	}
	if c.stream.accepted(msg.ID) {
		c.send(TypeAck, msg.ID, Ack{Duplicate: true})
		return false
	}
	switch msg.Type {
	case TypeTurnPlayed:
		var played TurnPlayed
		if decodeStrict(msg.Data, &played) != nil {
			return c.protocolError(msg.ID, "invalid turn.played data")
		}
		if handled, closed := c.reversePlayed(ctx, msg.ID, played); handled {
			return closed
		}
		c.turnPlayed(msg.ID, played)
		return false
	case TypeReverseDone:
		var done ReverseDone
		if decodeStrict(msg.Data, &done) != nil {
			return c.protocolError(msg.ID, "invalid reverse.done data")
		}
		return c.reverseDone(ctx, msg.ID, done)
	case TypeReady:
		if !emptyData(msg.Data) {
			return c.protocolError(msg.ID, "ready carries no data")
		}
		return c.ready(ctx, msg.ID)
	case TypeNudge:
		var asked Nudge
		if decodeStrict(msg.Data, &asked) != nil {
			return c.protocolError(msg.ID, "invalid nudge data")
		}
		c.nudge(ctx, msg.ID, asked)
		return false
	case TypeClarify:
		var asked Clarify
		if decodeStrict(msg.Data, &asked) != nil || !asked.validAsk() {
			return c.protocolError(msg.ID, "invalid clarify data")
		}
		asked.Ask = strings.TrimSpace(asked.Ask)
		c.clarify(ctx, msg.ID, asked)
		return false
	case TypeRepeat:
		var asked Repeat
		if decodeStrict(msg.Data, &asked) != nil {
			return c.protocolError(msg.ID, "invalid repeat data")
		}
		c.repeat(ctx, msg.ID, asked)
		return false
	case TypeAnswerText:
		var answer AnswerText
		if decodeStrict(msg.Data, &answer) != nil {
			return c.protocolError(msg.ID, "invalid answer.text data")
		}
		if !c.answerAllowed(msg.ID, answer.Position) {
			return false
		}
		return c.processAnswer(ctx, msg.ID, answer.Position, nil, answer.Text, answer.ClientThinkingMs, answer.WasHeld)
	case TypeAnswerConfirm:
		var asked AnswerConfirm
		if decodeStrict(msg.Data, &asked) != nil {
			return c.protocolError(msg.ID, "invalid answer.confirm data")
		}
		return c.confirm(ctx, msg.ID, asked)
	case TypeAnswerSkip:
		var asked AnswerSkip
		if decodeStrict(msg.Data, &asked) != nil {
			return c.protocolError(msg.ID, "invalid answer.skip data")
		}
		return c.skip(ctx, msg.ID, asked)
	default:
		var chunk AnswerAudio
		if decodeStrict(msg.Data, &chunk) != nil {
			return c.protocolError(msg.ID, "invalid answer.audio data")
		}
		return c.answerChunk(ctx, msg.ID, chunk)
	}
}

func (c *conn) turnPlayed(id string, played TurnPlayed) {
	switch {
	case c.current != nil && played.Position < c.current.Position, c.current == nil && played.Position <= c.answered:
		c.send(TypeAck, id, Ack{Duplicate: true})
	case c.current == nil || played.Position != c.current.Position:
		c.sendError(id, CodeInvalidState, "no interviewer turn is playing at that position", false, false)
	case c.state == StateListening:
		c.send(TypeAck, id, Ack{Duplicate: true})
	case c.state == StateInterviewerSpeaking:
		c.stream.accept(id)
		c.setState(StateListening, id)
	default:
		c.sendError(id, CodeInvalidState, "the interviewer turn cannot end now", false, false)
	}
}

// answerAllowed applies the durable position guard and the state rule to a new answer. An answer for a
// stored position is acknowledged as a duplicate without any work.
func (c *conn) answerAllowed(id string, position int32) bool {
	if position >= 1 && position <= c.answered {
		c.send(TypeAnswerAccepted, id, AnswerAccepted{Position: position, AnsweredCount: c.answered, Duplicate: true})
		return false
	}
	if c.inReverse() && position > c.answered && position < c.current.Position {
		// A reverse question already asked (a resend after a reconnect): nothing changes.
		c.send(TypeAnswerAccepted, id, AnswerAccepted{Position: position, AnsweredCount: c.answered, Duplicate: true, Reverse: true})
		return false
	}
	if c.current == nil || position != c.current.Position {
		c.sendError(id, string(apperror.CodeInterviewTurnConflict), "the answer is not for the current question", false, false)
		c.sendSync("", nil)
		return false
	}
	if c.current.Kind == domain.TurnGreeting {
		c.sendError(id, CodeInvalidState, "the greeting takes no answer; send ready", false, false)
		return false
	}
	if c.state != StateListening {
		c.sendError(id, CodeInvalidState, "answers are accepted only while listening", false, false)
		return false
	}
	return true
}

// answerChunk adds one chunk of a recorded answer and processes the answer on its final chunk.
func (c *conn) answerChunk(ctx context.Context, id string, chunk AnswerAudio) bool {
	if c.buffer == nil || c.buffer.id != id {
		c.buffer = nil
		if !c.answerAllowed(id, chunk.Position) {
			return false
		}
		mediaType, ok := normalizeAudioType(chunk.MimeType)
		switch {
		case chunk.Chunk != 0 || chunk.MimeType == "":
			c.sendError(id, CodeAudioChunkOrder, "a recording starts with chunk 0 and its mime_type", true, false)
			return false
		case !ok:
			c.sendError(id, CodeAudioFormatUnsupported, "the recording format is not supported", true, false)
			return false
		}
		if chunk.Mode != "" && chunk.Mode != ModeReplace && chunk.Mode != ModeAppend {
			return c.protocolError(id, "unknown answer mode")
		}
		if !c.recordingAllowed(id, chunk.BaseTake) {
			return false
		}
		c.buffer = &answerBuffer{
			id: id, position: chunk.Position, mediaType: mediaType,
			appends: chunk.Mode == ModeAppend, base: chunk.BaseTake, baseText: chunk.BaseText,
			clientThinkingMs: chunk.ClientThinkingMs, wasHeld: chunk.WasHeld,
		}
	}
	result, code := c.buffer.add(chunk)
	switch {
	case code != "":
		c.buffer = nil
		c.sendError(id, code, "the recording was discarded; record the answer again", true, false)
		return false
	case result != chunkComplete:
		return false
	}
	spoken := recording{
		audio:   Audio{Data: c.buffer.data, MimeType: c.buffer.mediaType},
		appends: c.buffer.appends, base: c.buffer.base, baseText: c.buffer.baseText,
		clientThinkingMs: c.buffer.clientThinkingMs, wasHeld: c.buffer.wasHeld,
	}
	c.buffer = nil
	return c.processAnswer(ctx, id, chunk.Position, &spoken, "", spoken.clientThinkingMs, spoken.wasHeld)
}

// recording is one whole spoken answer and how it applies to the open draft.
type recording struct {
	audio            Audio
	appends          bool
	base             int32
	baseText         string
	clientThinkingMs *int32
	wasHeld          bool
}

// recordingAllowed checks a new recording against the draft it builds on, before any transcription.
func (c *conn) recordingAllowed(id string, base int32) bool {
	var take int32
	if c.draft != nil {
		take = c.draft.Take
	}
	switch {
	case base < take:
		// Already applied (a resend after a reconnect or a restart): show where the draft stands.
		c.stream.accept(id)
		c.sendDraft(id)
	case base > take:
		c.sendError(id, CodeDraftOutOfDate, "the recording builds on a draft that changed", false, false)
		c.sendDraft("")
	default:
		return true
	}
	return false
}

// sendDraft sends the open draft, if there is one.
func (c *conn) sendDraft(replyTo string) {
	if c.draft == nil {
		return
	}
	c.send(TypeAnswerDraft, replyTo, AnswerDraft{
		Position: c.draft.Position, Transcript: c.draft.Transcript, Take: c.draft.Take,
		DurationMs:    c.draft.Audio.Milliseconds(),
		LowConfidence: c.draft.LowConfidence && c.engine.sttConfidenceThreshold > 0,
	})
}

// confirm stores the draft the Candidate reviewed.
func (c *conn) confirm(ctx context.Context, id string, asked AnswerConfirm) bool {
	if !c.answerAllowed(id, asked.Position) {
		return false
	}
	if c.draft == nil {
		c.sendError(id, CodeInvalidState, "there is no draft to confirm", false, false)
		return false
	}
	if asked.Take != c.draft.Take {
		c.sendError(id, CodeDraftOutOfDate, "the draft changed; review it again", false, false)
		c.sendDraft("")
		return false
	}
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	c.setState(StateProcessing, id)
	// The confirmed answer goes on to the next turn (follow-up, signal, delivery, synthesis) in this same work
	// context, so it gets the budget of a typed answer rather than the bare persist time.
	work, cancel := context.WithTimeout(context.WithoutCancel(ctx), c.engine.turnTimeout())
	defer cancel()
	draft := *c.draft
	if text := strings.TrimSpace(asked.Text); text != "" {
		draft = draft.Edit(text)
	}
	if c.inReverse() {
		return c.reverseAnswer(work, id, draft.Position, draft.Transcript)
	}
	work = c.withTurnTelemetry(work, draft.Position, draft.ClientThinkingMs, draft.WasHeld)
	session, err := c.engine.sessions.ConfirmDraft(work, c.p.CandidateID, c.p.Role, c.p.SessionID, draft)
	if err != nil {
		return c.answerFailed(work, id, err)
	}
	return c.answerStored(work, id, draft.Position, session, draft.Transcript)
}

func (c *conn) withTurnTelemetry(ctx context.Context, position int32, clientThinkingMs *int32, wasHeld bool) context.Context {
	hadReconnect := c.lease != nil && c.lease.resumed && !c.lease.resumedConsumed
	if hadReconnect {
		c.lease.resumedConsumed = true
	}
	return domain.WithTurnTelemetry(ctx, domain.TurnTelemetryMeta{
		ClientThinkingMs: clientThinkingMs,
		WasHeld:          wasHeld,
		RepeatCount:      int32(c.stream.positionRepeats[position]),
		NudgeCount:       int32(c.stream.nudges[position]),
		HadReconnect:     hadReconnect,
	})
}

// processAnswer takes one answer: a typed one is stored and the session moves on; a spoken one is
// transcribed into the draft the Candidate reviews. The work runs on a context detached from the socket: an
// answer that fully arrived is kept even if the socket drops meanwhile, so the reconnect continues after it.
func (c *conn) processAnswer(ctx context.Context, id string, position int32, spoken *recording, text string, clientThinkingMs *int32, wasHeld bool) bool {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	c.setState(StateProcessing, id)

	work, cancel := context.WithTimeout(context.WithoutCancel(ctx), c.engine.turnTimeout())
	defer cancel()
	if c.inReverse() {
		if spoken != nil {
			return c.reverseDraft(work, id, *spoken)
		}
		return c.reverseAnswer(work, id, position, text)
	}
	if spoken != nil {
		return c.draftAnswer(work, id, *spoken)
	}

	work = c.withTurnTelemetry(work, position, clientThinkingMs, wasHeld)
	var session domain.Session
	var err error
	if c.current.Kind == domain.TurnFollowUp {
		session, err = c.engine.sessions.AppendFollowUp(work, c.p.CandidateID, c.p.Role, c.p.SessionID, *c.current, text)
	} else {
		session, err = c.engine.sessions.AppendTurn(work, c.p.CandidateID, c.p.Role, c.p.SessionID, position, text)
	}
	if err != nil {
		return c.answerFailed(work, id, err)
	}
	return c.answerStored(work, id, position, session, text)
}

// skip passes the open question on purpose (KAN-410): no answer is stored, no follow-up is decided, and a
// recording still being received is dropped.
func (c *conn) skip(ctx context.Context, id string, asked AnswerSkip) bool {
	if !c.answerAllowed(id, asked.Position) {
		return false
	}
	if c.inReverse() {
		c.sendError(id, CodeInvalidState, "a reverse question cannot be skipped; send reverse.done", false, false)
		return false
	}
	c.buffer = nil
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	c.setState(StateProcessing, id)

	work, cancel := context.WithTimeout(context.WithoutCancel(ctx), persistTimeout)
	defer cancel()
	work = c.withTurnTelemetry(work, asked.Position, nil, false)
	session, err := c.engine.sessions.Skip(work, c.p.CandidateID, c.p.Role, c.p.SessionID, *c.current)
	if err != nil {
		return c.answerFailed(work, id, err)
	}
	c.stream.accept(id)
	c.answered = session.AnsweredTurns
	c.draft = nil
	c.send(TypeAnswerAccepted, id, AnswerAccepted{Position: asked.Position, AnsweredCount: session.AnsweredTurns, Skipped: true})
	return c.advance(work, false)
}

// markSTTFailed keeps a recording failure of a core question, so a question left unanswered by it is not
// taken for the Candidate's doing (KAN-410). A failed write never blocks the retry.
func (c *conn) markSTTFailed(ctx context.Context) {
	if c.current.Kind != domain.TurnCore {
		return
	}
	if err := c.engine.sessions.MarkSTTFailed(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID, c.current.QuestionNumber); err != nil {
		c.log.Warn("recording failure was not marked", "error", err)
	}
}

// draftAnswer transcribes a recording into the open draft and listens again. A recording that ends after the
// time limit is stored at once: there is no time left to review it, and time up never cuts an answer.
func (c *conn) draftAnswer(ctx context.Context, id string, spoken recording) bool {
	transcript, err := c.transcribe(ctx, spoken.audio)
	if err == nil && spoken.appends && c.draft != nil && c.draft.Audio+transcript.Duration > MaxAnswerDuration+answerDurationGrace {
		err = ErrAnswerTooLong
	}
	if err != nil {
		code, message := CodeSTTFailed, "the answer could not be transcribed; answer again"
		switch {
		case errors.Is(err, ErrNoSpeech):
			code, message = CodeSTTNoSpeech, "no speech was recognized; answer again"
		case errors.Is(err, ErrUnsupportedAudio):
			code, message = CodeAudioFormatUnsupported, "the recording could not be decoded; record the answer again"
		case errors.Is(err, ErrAnswerTooLong):
			code, message = CodeAnswerTooLong, "the answer is longer than 3 minutes; answer again more briefly"
		default:
			c.log.Warn("live interview transcription failed", "error", err)
		}
		// A recording that is too long is the Candidate's to shorten, not a failure to hear it.
		if code != CodeAnswerTooLong {
			c.markSTTFailed(ctx)
		}
		c.retryAnswer(id, code, message)
		return false
	}
	draft, err := c.engine.sessions.SaveDraft(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID, *c.current, domain.Take{
		Text: transcript.Text, Audio: transcript.Duration, Append: spoken.appends, Base: spoken.base, BaseText: spoken.baseText,
		LowConfidence:    stt.BelowConfidence(transcript.Confidence, c.engine.sttConfidenceThreshold),
		ClientThinkingMs: spoken.clientThinkingMs, WasHeld: spoken.wasHeld,
	})
	if err != nil {
		return c.answerFailed(ctx, id, err)
	}
	c.stream.accept(id)
	c.draft = &draft
	if c.timeRanOut(ctx) {
		confirmCtx := c.withTurnTelemetry(ctx, draft.Position, draft.ClientThinkingMs, draft.WasHeld)
		session, err := c.engine.sessions.ConfirmDraft(confirmCtx, c.p.CandidateID, c.p.Role, c.p.SessionID, draft)
		if err != nil {
			// The recording is applied, so a resend of it is only acknowledged: the room needs the
			// draft to confirm it.
			c.sendDraft(id)
			return c.answerFailed(ctx, id, err)
		}
		return c.answerStored(ctx, id, draft.Position, session, draft.Transcript)
	}
	c.sendDraft(id)
	c.setState(StateListening, "")
	return false
}

// answerStored acknowledges a stored answer and moves past it.
func (c *conn) answerStored(ctx context.Context, id string, position int32, session domain.Session, text string) bool {
	c.stream.accept(id)
	stored := session.AnsweredTurns > c.answered
	c.answered = session.AnsweredTurns
	c.draft = nil
	// The Candidate sees their own transcript in every room, so they can check what was understood.
	// Recruitment answers still stay Recruiter-only evidence for every later read.
	transcript := strings.TrimSpace(text)
	c.send(TypeAnswerAccepted, id, AnswerAccepted{Position: position, AnsweredCount: session.AnsweredTurns, Transcript: &transcript})
	// Only a newly stored answer can lead to a follow-up; a retry that changed nothing never does.
	return c.advance(ctx, stored)
}

func (c *conn) transcribe(ctx context.Context, audio Audio) (Transcript, error) {
	ctx, cancel := context.WithTimeout(aiusage.WithTask(ctx, "stt_answer"), c.engine.sttTimeout)
	defer cancel()
	transcript, err := c.engine.transcriber.Transcribe(ctx, audio)
	if err != nil {
		return Transcript{}, err
	}
	if transcript.Duration > MaxAnswerDuration+answerDurationGrace {
		return Transcript{}, ErrAnswerTooLong
	}
	if strings.TrimSpace(transcript.Text) == "" {
		return Transcript{}, ErrNoSpeech
	}
	return transcript, nil
}

// retryAnswer reports a recoverable answer failure and listens again.
func (c *conn) retryAnswer(id, code, message string) {
	c.sendError(id, code, message, true, false)
	c.setState(StateListening, id)
}

// answerFailed maps a storage failure of an answer. It reports whether the socket was closed.
func (c *conn) answerFailed(ctx context.Context, id string, err error) bool {
	switch {
	case errors.Is(err, domain.ErrDraftOutOfDate):
		// Another socket changed the draft: resend the truth.
		c.sendError(id, CodeDraftOutOfDate, "the draft changed; review it again", false, false)
		return c.syncAndDeliver(ctx, id)
	}
	switch codeOf(err) {
	case apperror.CodeInterviewCompleted:
		return c.finishCompleted(ctx, id)
	case apperror.CodeInterviewTurnConflict:
		// The stored session moved on (another socket answered first): resend the truth.
		c.sendError(id, string(apperror.CodeInterviewTurnConflict), "the session moved on; continuing from the stored state", false, false)
		return c.syncAndDeliver(ctx, id)
	case apperror.CodeValidation:
		c.retryAnswer(id, string(apperror.CodeValidation), appMessage(err))
		return false
	case apperror.CodeApplicationNotEligible:
		// The window closed under an answer: end the session on what is stored, if it still can be.
		if c.timeRanOut(ctx) && c.endTimedOut(ctx, id, false) {
			return true
		}
		return c.fatal(err, id)
	case apperror.CodeInterviewNotFound, apperror.CodeForbidden:
		return c.fatal(err, id)
	}
	c.log.Error("live interview answer could not be stored", "error", err)
	c.retryAnswer(id, string(apperror.CodeInternal), "the answer could not be stored; send it again")
	return false
}

// advance moves past a stored answer: a follow-up when one is decided (only after a new answer), else
// the next core question, or completion after the last one. A superseded socket stops here and leaves
// the next turn to the socket that took over. It still decides the follow-up of its new answer, because
// nothing else will: the follow-up is stored, and the new socket, waiting on the turn lock, delivers it.
func (c *conn) advance(ctx context.Context, newAnswer bool) bool {
	select {
	case <-c.lease.superseded:
		c.close(CloseSuperseded, "another connection took over this interview")
		if newAnswer {
			if _, err := c.engine.sessions.FollowUp(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID); err != nil &&
				codeOf(err) != apperror.CodeInterviewCompleted {
				c.log.Warn("follow-up of a superseded socket was not decided", "error", err)
			}
		}
		return true
	default:
	}
	c.setState(StateTransitioning, "")
	return c.next(ctx, newAnswer)
}

// next delivers the turn after a transition: a follow-up when one is decided (only after a new answer),
// else the next core question, or completion after the last one.
func (c *conn) next(ctx context.Context, newAnswer bool) bool {
	var delivery domain.Delivery
	var err error
	var state domain.ReactionState
	if newAnswer {
		delivery, err = c.engine.sessions.FollowUp(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
		state = delivery.Reaction
	}
	if err == nil && delivery.Question == nil {
		delivery, err = c.engine.sessions.Deliver(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
	}
	if err != nil {
		if codeOf(err) == apperror.CodeInterviewCompleted {
			return c.finishEnded(ctx, "", true)
		}
		return c.fatal(err, "")
	}
	c.apply(delivery)
	if delivery.Question == nil {
		return c.reverseOrComplete(ctx, "", false)
	}
	reaction := ""
	if newAnswer && c.engine.reactions {
		// The reaction is spoken with the turn, never stored: the turn the session keeps is the question.
		// A change of topic says a transition line instead (KAN-415).
		state = leadState(delivery, state)
		if reaction = domain.PickReaction(state, c.stream.lastReaction, c.engine.intn); reaction != "" {
			c.stream.lastReaction = reaction
		}
	}
	turn := c.performTurn(ctx, delivery, reaction, state)
	if c.timeRanOut(ctx) && c.endTimedOut(ctx, "", true) {
		return true
	}
	c.setState(StateInterviewerSpeaking, "")
	c.send(TypeInterviewerTurn, "", turn)
	c.sendDraft("")
	return false
}

// complete completes the session after its last answer and closes the socket with 1000. The service
// starts the evaluation once.
func (c *conn) complete(ctx context.Context, closing bool) bool {
	work, cancel := context.WithTimeout(context.WithoutCancel(ctx), persistTimeout)
	defer cancel()
	session, err := c.engine.sessions.Complete(work, c.p.CandidateID, c.p.Role, c.p.SessionID)
	if err != nil {
		return c.fatal(err, "")
	}
	if closing {
		c.sayClosing(work, session)
	}
	c.current = nil
	c.setState(StateCompleted, "")
	c.send(TypeSessionCompleted, "", SessionCompleted{EvaluationStatus: string(session.EvaluationStatus), EndReason: endReason(session)})
	c.close(websocket.CloseNormalClosure, "interview completed")
	return true
}

// endedElsewhere reports a session that another path ended. It waits for this socket's turn work, so the
// end is reported after any answer still being stored.
func (c *conn) endedElsewhere(ctx context.Context) {
	c.stream.turn.Lock()
	defer c.stream.turn.Unlock()
	c.finishCompleted(ctx, "")
}

// finishCompleted reports a session that is already completed and closes with 1000.
func (c *conn) finishCompleted(ctx context.Context, replyTo string) bool {
	return c.finishEnded(ctx, replyTo, false)
}

// finishEnded is finishCompleted; with closing it first says the closing line of the stored end reason
// (KAN-415).
func (c *conn) finishEnded(ctx context.Context, replyTo string, closing bool) bool {
	session, err := c.engine.sessions.Get(ctx, c.p.CandidateID, c.p.Role, c.p.SessionID)
	if err != nil {
		return c.fatal(err, replyTo)
	}
	if closing {
		c.sayClosing(ctx, session)
	}
	status := string(session.EvaluationStatus)
	c.state, c.current = StateCompleted, nil
	c.sessionType, c.questionCount, c.answered = session.Type, session.QuestionCount, session.AnsweredTurns
	c.timeLimit, c.deadline = session.TimeLimitMinutes, session.Deadline
	c.sendSync(replyTo, &status)
	c.send(TypeSessionCompleted, "", SessionCompleted{EvaluationStatus: status, EndReason: endReason(session)})
	c.close(websocket.CloseNormalClosure, "interview completed")
	return true
}

// fatal reports an error that ends the socket. A closed recruitment window or a session that is no
// longer the Candidate's closes with 4003; anything else is internal and closes with 1011, and the
// client reconnects.
func (c *conn) fatal(err error, replyTo string) bool {
	switch code := codeOf(err); code {
	case apperror.CodeApplicationNotEligible, apperror.CodeInterviewNotFound, apperror.CodeForbidden:
		c.sendError(replyTo, string(code), appMessage(err), false, true)
		c.close(CloseNotEligible, "this interview no longer accepts answers")
	default:
		c.log.Error("live interview failed", "error", err)
		c.sendError(replyTo, string(apperror.CodeInternal), "the interview could not continue; reconnect", true, true)
		c.close(websocket.CloseInternalServerErr, "internal error")
	}
	return true
}

// performTurn builds the interviewer turn with synthesized speech and its performance cues. A missing
// voice or a failed synthesis sends the turn as text only, without cues; the interview never stops for
// speech. A non-empty reaction is spoken before the question as part of the same turn: the turn's text,
// speech and cues cover both, while d.Question keeps the question alone.
func (c *conn) performTurn(ctx context.Context, d domain.Delivery, reaction string, state domain.ReactionState) InterviewerTurn {
	return c.turnSpeech(d, reaction, state)(ctx)
}

// turnSpeech takes what a turn needs from the connection and returns what speaks it. That reads nothing of
// the connection, so it may run off the run goroutine.
func (c *conn) turnSpeech(d domain.Delivery, reaction string, state domain.ReactionState) func(context.Context) InterviewerTurn {
	q := *d.Question
	text := q.Text
	var lead *reactionLead
	if reaction != "" {
		text = reaction + " " + q.Text
		lead = &reactionLead{Words: len(strings.Fields(reaction)), State: state}
	}
	turn := newTurn(d, text)
	voice, greeted, engine, log := d.ProviderVoiceID, c.stream.greeted, c.engine, c.log
	return func(ctx context.Context) InterviewerTurn {
		if voice == "" || !engine.speak(ctx, log, voice, &turn) {
			return turn
		}
		// Cues only accompany spoken audio: a text-only turn is shown idle and neutral (KAN-250).
		turn.Cues = planCues(q, turn.Words, greeted, lead)
		return turn
	}
}

// newTurn is the delivery's question saying text, before any speech.
func newTurn(d domain.Delivery, text string) InterviewerTurn {
	q := d.Question
	return InterviewerTurn{
		Position: q.Position, QuestionNumber: q.QuestionNumber, Kind: string(q.Kind), QuestionCount: d.QuestionCount, Text: text,
		AudioStatus: AudioNoVoice, Visemes: []Viseme{}, BlendShapes: []BlendShapeFrame{}, Words: []WordTiming{}, Cues: []Cue{},
		Deadline: formatDeadline(d.Deadline),
	}
}

// speak adds the speech of the turn's text. It reports false, leaving a text-only turn, when that fails. It
// touches no connection state, so it may run off the run goroutine.
func (e *Engine) speak(ctx context.Context, log *slog.Logger, voice string, turn *InterviewerTurn) bool {
	result, ok := e.synthesize(ctx, log, voice, turn.Text)
	if !ok {
		turn.AudioStatus = AudioUnavailable
		return false
	}
	turn.AudioStatus = AudioReady
	turn.Audio = &TurnAudio{MimeType: result.MimeType, Data: result.Audio}
	for _, v := range result.Visemes {
		turn.Visemes = append(turn.Visemes, Viseme{OffsetMs: v.OffsetMs, ID: v.ID})
	}
	for _, f := range result.BlendShapes {
		turn.BlendShapes = append(turn.BlendShapes, BlendShapeFrame{OffsetMs: f.OffsetMs, Values: roundWeights(f.Values)})
	}
	for _, w := range result.Words {
		turn.Words = append(turn.Words, WordTiming{OffsetMs: w.OffsetMs, DurationMs: w.DurationMs, Text: w.Text})
	}
	return true
}

// roundWeights keeps three decimals of each blend-shape weight. The avatar cannot show finer steps, and a
// float32 widened to float64 would otherwise print about 17 digits per value in JSON, multiplying the size
// of a 60 FPS, 55-value timeline several times over.
func roundWeights(values []float32) []float64 {
	out := make([]float64, len(values))
	for i, v := range values {
		out[i] = math.Round(float64(v)*1000) / 1000
	}
	return out
}

// synthesize speaks one text, through the cache. It reports false on any failure, which the caller turns
// into a text-only turn.
func (e *Engine) synthesize(ctx context.Context, log *slog.Logger, voice, text string) (tts.Result, bool) {
	if cached, ok := e.cache.get(voice, text); ok {
		return cached, true
	}
	ctx, cancel := context.WithTimeout(aiusage.WithTask(ctx, "tts_interviewer"), synthesisTimeout)
	defer cancel()
	result, err := e.synthesizer.Synthesize(ctx, tts.Request{Text: text, ProviderVoiceID: voice})
	if err != nil {
		log.Warn("interviewer speech unavailable; sending the turn as text", "error", err)
		return tts.Result{}, false
	}
	if len(result.Audio) == 0 || len(result.Audio) > MaxInterviewerAudio {
		log.Warn("interviewer speech unusable; sending the turn as text", "audio_bytes", len(result.Audio))
		return tts.Result{}, false
	}
	e.cache.put(voice, text, result)
	return result, true
}

func (c *conn) setState(state State, replyTo string) {
	c.state = state
	c.send(TypeState, replyTo, StateChange{State: state, Position: c.openPosition()})
}

func (c *conn) sendSync(replyTo string, evaluationStatus *string) {
	c.send(TypeSessionSync, replyTo, SessionSync{
		SessionID: c.p.SessionID.String(), SessionType: string(c.sessionType), State: c.state,
		QuestionCount: c.questionCount, AnsweredCount: c.answered, Position: c.openPosition(),
		QuestionNumber: c.openQuestionNumber(), Resumed: c.lease.resumed, RestoredQuestion: c.current != nil && c.restoredQuestion, EvaluationStatus: evaluationStatus,
		ServerTime:       time.Now().UTC().Format(time.RFC3339),
		TimeLimitSeconds: limitSeconds(c.timeLimit), Deadline: formatDeadline(c.deadline),
		VoiceInterrupt: c.voiceOn && c.sessionType == domain.TypePractice,
	})
}

// limitSeconds is a time limit in minutes as seconds, nil without one.
func limitSeconds(minutes *int32) *int32 {
	if minutes == nil {
		return nil
	}
	seconds := *minutes * 60
	return &seconds
}

// formatDeadline is a deadline as an RFC 3339 UTC time, nil without one.
func formatDeadline(deadline *time.Time) *string {
	if deadline == nil {
		return nil
	}
	formatted := deadline.UTC().Format(time.RFC3339)
	return &formatted
}

// endReason is how an ended session ended, for session.completed.
func endReason(session domain.Session) *string {
	if session.EndReason == nil {
		return nil
	}
	reason := string(*session.EndReason)
	return &reason
}

// openPosition is the current question's position while one is open.
func (c *conn) openPosition() *int32 {
	if c.current == nil || c.state == StateTransitioning || c.state == StateCompleted {
		return nil
	}
	position := c.current.Position
	return &position
}

// openQuestionNumber is the current question's core question number while one is open.
func (c *conn) openQuestionNumber() *int32 {
	if c.openPosition() == nil {
		return nil
	}
	number := c.current.QuestionNumber
	return &number
}

// sendError sends an error message. A fatal one is followed by a close.
func (c *conn) sendError(replyTo, code, message string, retryable, fatal bool) {
	c.send(TypeError, replyTo, ErrorData{Code: code, Message: message, Retryable: retryable, Fatal: fatal})
}

func (c *conn) protocolError(replyTo, message string) bool {
	c.protocolErrors++
	fatal := c.protocolErrors >= maxProtocolErrors
	c.sendError(replyTo, CodeProtocolError, message, false, fatal)
	if fatal {
		c.close(CloseProtocolViolation, "too many protocol errors")
	}
	return fatal
}

// send stamps the next sequence number of the session's stream and writes one message. After a failed
// write the socket is treated as gone; the reader then ends the loop.
func (c *conn) send(messageType, replyTo string, data any) {
	if c.broken {
		return
	}
	payload, err := json.Marshal(ServerMessage{
		V: ProtocolVersion, Stream: c.stream.id, Seq: c.stream.nextSeq(), Type: messageType, ReplyTo: replyTo, Data: data,
	})
	if err != nil {
		c.log.Error("live interview message could not be encoded", "type", messageType, "error", err)
		return
	}
	_ = c.ws.SetWriteDeadline(time.Now().Add(writeTimeout))
	if err := c.ws.WriteMessage(websocket.TextMessage, payload); err != nil {
		c.broken = true
	}
}

func (c *conn) close(code int, reason string) {
	if c.broken {
		return
	}
	writeClose(c.ws, code, reason)
	c.broken = true
}

// writeClose sends a close frame; the caller closes the connection afterwards.
func writeClose(ws *websocket.Conn, code int, reason string) {
	if len(reason) > closeReasonMaxBytes {
		reason = reason[:closeReasonMaxBytes]
	}
	_ = ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(writeTimeout))
}

var commandIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,` + fmt.Sprint(maxCommandIDLength) + `}$`)

// decodeStrict decodes exactly one JSON value and refuses unknown fields.
func decodeStrict(data []byte, target any) error {
	if len(bytes.TrimSpace(data)) == 0 {
		return errors.New("empty JSON")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		return errors.New("trailing data")
	}
	return nil
}

// emptyData reports whether a message carries no data: absent, null or {}.
func emptyData(data json.RawMessage) bool {
	trimmed := bytes.TrimSpace(data)
	return len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) || bytes.Equal(trimmed, []byte("{}"))
}

func codeOf(err error) apperror.Code {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return appErr.Code
	}
	return ""
}

func appMessage(err error) string {
	var appErr *apperror.AppError
	if errors.As(err, &appErr) {
		return appErr.Message
	}
	return "request failed"
}

// Device reminders share the voice path but never consume a question's silence prompts.
var deviceLines = map[string][2]string{
	"mic-off":     {"Please turn on your microphone when you're ready to answer.", "When you're ready, switch on your microphone so I can hear you."},
	"mic-lost":    {"I've lost your audio. Could you check your microphone?", "Your audio cut out. Please check your microphone."},
	"camera-lost": {"I've lost your video. Could you check your camera?", "Your video cut out. Please check your camera."},
}
