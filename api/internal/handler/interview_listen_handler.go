package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/pkg/voicelive"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/cog-forge/rolecue/api/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// ListenSubprotocol is the WebSocket subprotocol of the listen socket (KAN-419, docs/interview-ws-protocol.md).
const ListenSubprotocol = "rolecue.listen.v1"

const (
	listenFrameLimit = 64 << 10
	// listenBytesPerSecond is 16 kHz mono PCM16.
	listenBytesPerSecond = voicelive.SampleRate * 2
	// defaultListenAudioLimit is 15 minutes of audio per socket.
	defaultListenAudioLimit = 15 * 60 * listenBytesPerSecond
	defaultListenRecheck    = 30 * time.Second
	listenVerifyTimeout     = 10 * time.Second
	listenWriteTimeout      = 10 * time.Second
	closeListenProtocol     = 4000
	closeListenSuperseded   = 4001
)

// ListenSession is one Voice Live connection in the listener role. voicelive.Session implements it.
type ListenSession interface {
	Append(pcm []byte) error
	Events() <-chan voicelive.Event
	Close() error
}

// ListenConfig turns the listen socket on. Enabled is the Admin switch with a configured Voice Live, read at each
// handshake and at every recheck of an open socket; Dial opens a Voice Live connection.
type ListenConfig struct {
	Enabled func(ctx context.Context) bool
	Dial    func(ctx context.Context) (ListenSession, error)
}

// WithListener serves the listen socket next to the live socket: same origins, same session checks.
func (h *InterviewLiveHandler) WithListener(cfg ListenConfig) *InterviewLiveHandler {
	h.listen = cfg
	h.listeners = map[uuid.UUID]*listenConn{}
	h.listenAudioLimit = defaultListenAudioLimit
	h.listenRecheck = defaultListenRecheck
	h.listenUpgrader = websocket.Upgrader{
		HandshakeTimeout: liveHandshakeTimeout,
		Subprotocols:     []string{ListenSubprotocol},
		CheckOrigin:      func(r *http.Request) bool { return h.trusted(r.Header.Get("Origin")) },
	}
	return h
}

// Listen godoc
// @Summary Open the voice interruption listen socket
// @Description Candidate only, your own open practice session, with voice interruption turned on by an Admin (KAN-419). Upgrades to subprotocol rolecue.listen.v1: the browser streams 16 kHz mono PCM16 while the interviewer speaks and receives speech start, speech stop and the transcript from Azure Voice Live. Nothing is stored. Errors before the upgrade: VALIDATION_ERROR, INVALID_TOKEN, FORBIDDEN (untrusted Origin, not a Candidate, recruitment, ended session, switched off), INTERVIEW_NOT_FOUND.
// @Tags interviews
// @Security SessionCookie
// @Param Origin header string true "Trusted frontend origin"
// @Param Sec-WebSocket-Protocol header string true "rolecue.listen.v1"
// @Param id path string true "Interview session ID" format(uuid)
// @Success 101 "Switching Protocols"
// @Failure 400 {object} response.Envelope
// @Failure 401 {object} response.Envelope
// @Failure 403 {object} response.Envelope
// @Failure 404 {object} response.Envelope
// @Router /interviews/{id}/listen [get]
func (h *InterviewLiveHandler) Listen(c *gin.Context) {
	user, id, ok := interviewTarget(c)
	if !ok {
		return
	}
	if !h.trusted(c.GetHeader("Origin")) {
		response.Error(c, apperror.New(apperror.CodeForbidden, "a trusted Origin is required"))
		return
	}
	if !websocket.IsWebSocketUpgrade(c.Request) {
		response.Error(c, apperror.New(apperror.CodeValidation, "a WebSocket upgrade is required"))
		return
	}
	ctx := c.Request.Context()
	session, err := h.sessions.Get(ctx, user.ID, user.Role, id)
	if err != nil {
		response.Error(c, err)
		return
	}
	if h.listen.Dial == nil || h.listen.Enabled == nil || session.Type != domain.TypePractice || session.CompletedAt != nil || !h.listen.Enabled(ctx) {
		response.Error(c, apperror.New(apperror.CodeForbidden, "voice interruption is not available for this interview"))
		return
	}
	ws, err := h.listenUpgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		return
	}
	lc := &listenConn{h: h, ws: ws}
	defer func() { _ = ws.Close() }()
	if ws.Subprotocol() != ListenSubprotocol {
		lc.closeWith(closeListenProtocol, "offer the "+ListenSubprotocol+" subprotocol")
		return
	}
	h.register(id, lc)
	defer h.unregister(id, lc)
	// Every Voice Live connection of this socket is billed to the interview in the usage ledger (KAN-396).
	ctx = aiusage.WithInterview(aiusage.WithTask(ctx, "interview_listen"), id)
	verify := h.verifier(c.Request, user.ID)
	lc.serve(ctx, func(ctx context.Context) error {
		if s, err := h.sessions.Get(ctx, user.ID, user.Role, id); err != nil || s.CompletedAt != nil {
			return errListenEnded
		}
		if !h.listen.Enabled(ctx) {
			return errListenOff
		}
		return listenLogin(ctx, verify)
	})
}

// Why a recheck closes an open listen socket. The text is the close reason the browser gets.
var (
	errListenEnded = errors.New("the interview ended")
	errListenOff   = errors.New("voice interruption was turned off")
	errListenLogin = errors.New("the login is no longer valid")
)

// listenLogin authenticates the socket's login again, as the live engine does: only a rejection ends the
// socket, and a failure of the check itself is retried at the next interval.
func listenLogin(ctx context.Context, verify func(context.Context) error) error {
	if verify == nil {
		return nil
	}
	vctx, cancel := context.WithTimeout(ctx, listenVerifyTimeout)
	defer cancel()
	err := verify(vctx)
	if errors.Is(err, runtime.ErrSessionInvalid) {
		return errListenLogin
	}
	if err != nil && ctx.Err() == nil {
		logger.FromContext(ctx).Warn("listen socket login re-check failed; keeping the socket",
			logger.Op("interview.listen"), logger.Cause(err))
	}
	return nil
}

// register makes lc the session's listen socket and closes the one it replaces.
func (h *InterviewLiveHandler) register(id uuid.UUID, lc *listenConn) {
	h.listenMu.Lock()
	older := h.listeners[id]
	h.listeners[id] = lc
	h.listenMu.Unlock()
	if older != nil {
		older.closeWith(closeListenSuperseded, "the interview listens in another tab")
	}
}

func (h *InterviewLiveHandler) unregister(id uuid.UUID, lc *listenConn) {
	h.listenMu.Lock()
	defer h.listenMu.Unlock()
	if h.listeners[id] == lc {
		delete(h.listeners, id)
	}
}

// listenConn relays one browser socket to Voice Live.
type listenConn struct {
	h     *InterviewLiveHandler
	ws    *websocket.Conn
	write sync.Mutex

	mu          sync.Mutex
	vl          *listenUpstream
	started     bool
	reopened    bool
	unavailable bool
	sent        int
	closing     bool
}

// listenUpstream is one Voice Live connection and the audio sent on it, for the ledger.
type listenUpstream struct {
	session ListenSession
	usage   *aiusage.Handle
	bytes   int
}

type listenMessage struct {
	Type     string `json:"type"`
	Position int32  `json:"position"`
}

func (lc *listenConn) serve(ctx context.Context, check func(context.Context) error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	lc.ws.SetReadLimit(listenFrameLimit)
	go lc.recheck(ctx, check)
	defer lc.shutdown()
	for {
		kind, data, err := lc.ws.ReadMessage()
		if err != nil {
			return
		}
		if kind == websocket.BinaryMessage {
			lc.forward(data)
			continue
		}
		var msg listenMessage
		if json.Unmarshal(data, &msg) != nil {
			continue
		}
		switch msg.Type {
		case "start":
			lc.start(ctx)
		case "stop":
			lc.mu.Lock()
			lc.started = false
			lc.mu.Unlock()
		}
	}
}

// recheck closes the socket once check refuses it. The read loop then ends and closes Voice Live too.
func (lc *listenConn) recheck(ctx context.Context, check func(context.Context) error) {
	ticker := time.NewTicker(lc.h.listenRecheck)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := check(ctx); err != nil {
				code := websocket.CloseNormalClosure
				if errors.Is(err, errListenLogin) {
					code = runtime.CloseSessionInvalid
				}
				lc.closeWith(code, err.Error())
				return
			}
		}
	}
}

func (lc *listenConn) start(ctx context.Context) {
	lc.mu.Lock()
	lc.started = true
	dial := lc.vl == nil && !lc.unavailable
	lc.mu.Unlock()
	if dial {
		lc.connect(ctx)
	}
}

// connect opens a Voice Live connection and pumps its events to the browser.
func (lc *listenConn) connect(ctx context.Context) {
	usage := aiusage.Start(ctx, "azure_voice_live", voicelive.Model, "")
	session, err := lc.h.listen.Dial(ctx)
	if err != nil {
		usage.Finish(context.WithoutCancel(ctx), aiusage.Result{Err: err, Reason: voicelive.Reason(err)})
		lc.fail(voicelive.Reason(err))
		return
	}
	up := &listenUpstream{session: session, usage: usage}
	lc.mu.Lock()
	if lc.closing || lc.unavailable {
		lc.mu.Unlock()
		_ = session.Close()
		finishUsage(ctx, usage, 0)
		return
	}
	lc.vl = up
	lc.mu.Unlock()
	go lc.pump(ctx, up)
}

func (lc *listenConn) pump(ctx context.Context, up *listenUpstream) {
	for e := range up.session.Events() {
		switch e.Kind {
		case voicelive.SpeechStarted:
			lc.send(map[string]any{"type": "speech.started"})
		case voicelive.SpeechStopped:
			lc.send(map[string]any{"type": "speech.stopped"})
		case voicelive.Transcript:
			if e.Text != "" {
				lc.send(map[string]any{"type": "transcript", "text": e.Text})
			}
		case voicelive.Error:
			// Quota and auth end the feature for the socket; other service errors are not fatal to a session.
			if e.Reason == voicelive.ReasonQuota || e.Reason == voicelive.ReasonAuth {
				lc.fail(e.Reason)
			}
		}
	}
	lc.mu.Lock()
	sent := up.bytes
	dropped := lc.vl == up && !lc.closing && !lc.unavailable
	if dropped {
		lc.vl = nil
	}
	reopen := dropped && !lc.reopened
	if reopen {
		lc.reopened = true
	}
	lc.mu.Unlock()
	finishUsage(ctx, up.usage, sent)
	switch {
	case reopen:
		lc.connect(ctx)
	case dropped:
		lc.fail(voicelive.ReasonService)
	}
}

// forward sends audio to Voice Live between start and stop, under the per-socket limit.
func (lc *listenConn) forward(pcm []byte) {
	lc.mu.Lock()
	up := lc.vl
	if !lc.started || up == nil || lc.unavailable {
		lc.mu.Unlock()
		return
	}
	if lc.sent+len(pcm) > lc.h.listenAudioLimit {
		lc.unavailable = true
		lc.vl = nil
		lc.mu.Unlock()
		_ = up.session.Close()
		lc.send(map[string]any{"type": "unavailable", "reason": "limit"})
		return
	}
	lc.sent += len(pcm)
	up.bytes += len(pcm)
	lc.mu.Unlock()
	_ = up.session.Append(pcm)
}

// fail turns listening off for the socket and tells the browser once.
func (lc *listenConn) fail(reason string) {
	lc.mu.Lock()
	if lc.unavailable || lc.closing {
		lc.mu.Unlock()
		return
	}
	lc.unavailable = true
	up := lc.vl
	lc.vl = nil
	lc.mu.Unlock()
	if up != nil {
		_ = up.session.Close()
	}
	lc.send(map[string]any{"type": "unavailable", "reason": reason})
}

func (lc *listenConn) shutdown() {
	lc.mu.Lock()
	lc.closing = true
	up := lc.vl
	lc.vl = nil
	lc.mu.Unlock()
	if up != nil {
		_ = up.session.Close()
	}
}

// finishUsage closes the ledger row of one Voice Live connection with the audio sent on it.
func finishUsage(ctx context.Context, usage *aiusage.Handle, sent int) {
	seconds := time.Duration(sent) * time.Second / listenBytesPerSecond
	usage.Finish(context.WithoutCancel(ctx), aiusage.Result{Quantities: []aiusage.Quantity{aiusage.Duration(aiusage.AudioSeconds, seconds)}})
}

func (lc *listenConn) send(v any) {
	lc.write.Lock()
	defer lc.write.Unlock()
	_ = lc.ws.SetWriteDeadline(time.Now().Add(listenWriteTimeout))
	_ = lc.ws.WriteJSON(v)
}

func (lc *listenConn) closeWith(code int, text string) {
	lc.write.Lock()
	defer lc.write.Unlock()
	_ = lc.ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, text), time.Now().Add(time.Second))
	_ = lc.ws.Close()
}
