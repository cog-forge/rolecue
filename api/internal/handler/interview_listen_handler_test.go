package handler

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cog-forge/rolecue/api/internal/config"
	authdomain "github.com/cog-forge/rolecue/api/internal/features/auth/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/cog-forge/rolecue/api/internal/features/interview/runtime"
	"github.com/cog-forge/rolecue/api/internal/middleware"
	"github.com/cog-forge/rolecue/api/internal/pkg/aiusage"
	"github.com/cog-forge/rolecue/api/internal/pkg/voicelive"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// listenSessions answers Get with a session it can change while a socket is open.
type listenSessions struct {
	mu      sync.Mutex
	session domain.Session
	err     error
}

func (s *listenSessions) Get(context.Context, uuid.UUID, string, uuid.UUID) (domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.session, s.err
}

func (s *listenSessions) end() {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.session.CompletedAt = &now
}

// fakeListen is one Voice Live connection: the test pushes events and reads the appended audio.
type fakeListen struct {
	events chan voicelive.Event
	mu     sync.Mutex
	audio  [][]byte
	closed bool
}

func newFakeListen() *fakeListen { return &fakeListen{events: make(chan voicelive.Event, 16)} }

func (f *fakeListen) Append(pcm []byte) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.audio = append(f.audio, append([]byte(nil), pcm...))
	return nil
}
func (f *fakeListen) Events() <-chan voicelive.Event { return f.events }
func (f *fakeListen) Close() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.closed {
		f.closed = true
		close(f.events)
	}
	return nil
}
func (f *fakeListen) chunks() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.audio)
}

// listenDials hands out fake connections in order and counts the dials.
type listenDials struct {
	mu    sync.Mutex
	conns []*fakeListen
	err   error
	n     int
	ready chan *fakeListen
}

func newListenDials() *listenDials { return &listenDials{ready: make(chan *fakeListen, 8)} }

func (d *listenDials) dial(context.Context) (ListenSession, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.n++
	if d.err != nil {
		return nil, d.err
	}
	f := newFakeListen()
	d.conns = append(d.conns, f)
	d.ready <- f
	return f, nil
}

func (d *listenDials) next(t *testing.T) *fakeListen {
	t.Helper()
	select {
	case f := <-d.ready:
		return f
	case <-time.After(2 * time.Second):
		t.Fatal("Voice Live was not dialed")
	}
	return nil
}

func (d *listenDials) count() int {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.n
}

type listenFixture struct {
	t        *testing.T
	server   *httptest.Server
	handler  *InterviewLiveHandler
	sessions *listenSessions
	dials    *listenDials
	id       uuid.UUID
	user     authdomain.User
	enabled  atomic.Bool
}

func newListenFixture(t *testing.T, kind domain.Type, enabled bool) *listenFixture {
	t.Helper()
	gin.SetMode(gin.TestMode)
	user := authdomain.User{ID: uuid.New(), Role: "candidate", OnboardingCompleted: true}
	f := &listenFixture{t: t, sessions: &listenSessions{session: domain.Session{Type: kind}}, dials: newListenDials(), id: uuid.New(), user: user}
	f.enabled.Store(enabled)
	f.handler = NewInterviewLiveHandler(f.sessions, &liveEngine{}, []string{liveOrigin}).WithListener(ListenConfig{
		Enabled: func(context.Context) bool { return f.enabled.Load() },
		Dial:    f.dials.dial,
	})
	r := gin.New()
	r.GET("/interviews/:id/listen", middleware.RequireAuth(onboardingSession{user}, config.CORSConfig{AllowOrigins: []string{liveOrigin}}), middleware.RequireOnboarding(), f.handler.Listen)
	f.server = httptest.NewServer(r)
	t.Cleanup(f.server.Close)
	return f
}

func (f *listenFixture) dial() (*websocket.Conn, *http.Response, error) {
	header := http.Header{"Origin": {liveOrigin}}
	dialer := websocket.Dialer{Subprotocols: []string{ListenSubprotocol}, HandshakeTimeout: 5 * time.Second}
	return dialer.Dial("ws"+strings.TrimPrefix(f.server.URL, "http")+"/interviews/"+f.id.String()+"/listen", header)
}

func (f *listenFixture) open() *websocket.Conn {
	f.t.Helper()
	ws, _, err := f.dial()
	if err != nil {
		f.t.Fatalf("dial: %v", err)
	}
	f.t.Cleanup(func() { _ = ws.Close() })
	return ws
}

func readListen(t *testing.T, ws *websocket.Conn) map[string]any {
	t.Helper()
	_ = ws.SetReadDeadline(time.Now().Add(2 * time.Second))
	var m map[string]any
	if err := ws.ReadJSON(&m); err != nil {
		t.Fatalf("read: %v", err)
	}
	return m
}

func start(t *testing.T, ws *websocket.Conn) {
	t.Helper()
	if err := ws.WriteJSON(map[string]any{"type": "start", "position": 1}); err != nil {
		t.Fatal(err)
	}
}

func eventually(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatal("condition not met")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestListenRefusals(t *testing.T) {
	for name, tc := range map[string]struct {
		kind    domain.Type
		enabled bool
		err     error
		status  int
	}{
		"recruitment":         {domain.TypeRecruitment, true, nil, http.StatusForbidden},
		"setting off":         {domain.TypePractice, false, nil, http.StatusForbidden},
		"another's session":   {domain.TypePractice, true, domain.ErrInterviewNotFound, http.StatusNotFound},
		"session is complete": {domain.TypePractice, true, nil, http.StatusForbidden},
	} {
		t.Run(name, func(t *testing.T) {
			f := newListenFixture(t, tc.kind, tc.enabled)
			f.sessions.err = tc.err
			if name == "session is complete" {
				f.sessions.end()
			}
			ws, resp, err := f.dial()
			if err == nil {
				_ = ws.Close()
				t.Fatal("the handshake succeeded")
			}
			defer func() { _ = resp.Body.Close() }()
			if resp.StatusCode != tc.status {
				t.Fatalf("status = %d, want %d", resp.StatusCode, tc.status)
			}
			if f.dials.count() != 0 {
				t.Fatal("a refused socket dialed Voice Live")
			}
		})
	}
}

func TestListenRelaysEvents(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	ws := f.open()
	start(t, ws)
	vl := f.dials.next(t)
	vl.events <- voicelive.Event{Kind: voicelive.SpeechStarted}
	vl.events <- voicelive.Event{Kind: voicelive.SpeechStopped}
	vl.events <- voicelive.Event{Kind: voicelive.Transcript, Text: "Do you mean Kafka?"}
	for _, want := range []string{"speech.started", "speech.stopped"} {
		if got := readListen(t, ws); got["type"] != want {
			t.Fatalf("event = %v, want %s", got, want)
		}
	}
	if got := readListen(t, ws); got["type"] != "transcript" || got["text"] != "Do you mean Kafka?" {
		t.Fatalf("event = %v", got)
	}
}

func TestListenDropsAudioOutsideStartStop(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	ws := f.open()
	_ = ws.WriteMessage(websocket.BinaryMessage, []byte{1, 2})
	start(t, ws)
	vl := f.dials.next(t)
	_ = ws.WriteMessage(websocket.BinaryMessage, []byte{3, 4})
	eventually(t, func() bool { return vl.chunks() == 1 })
	_ = ws.WriteJSON(map[string]any{"type": "stop"})
	_ = ws.WriteMessage(websocket.BinaryMessage, []byte{5, 6})
	start(t, ws)
	_ = ws.WriteMessage(websocket.BinaryMessage, []byte{7, 8})
	eventually(t, func() bool { return vl.chunks() == 2 })
	vl.mu.Lock()
	defer vl.mu.Unlock()
	if string(vl.audio[0]) != string([]byte{3, 4}) || string(vl.audio[1]) != string([]byte{7, 8}) {
		t.Fatalf("audio = %v", vl.audio)
	}
	if f.dials.count() != 1 {
		t.Fatalf("dials = %d, want one session kept for the socket", f.dials.count())
	}
}

func TestListenTakeover4001(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	older := f.open()
	// open returns once the handshake is done; the server registers the socket a moment later.
	// Without this wait the second socket can register first and the roles swap.
	eventually(t, func() bool {
		f.handler.listenMu.Lock()
		defer f.handler.listenMu.Unlock()
		return f.handler.listeners[f.id] != nil
	})
	f.open()
	_ = older.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, _, err := older.ReadMessage()
	var closeErr *websocket.CloseError
	if !errors.As(err, &closeErr) || closeErr.Code != 4001 {
		t.Fatalf("older socket: %v, want close 4001", err)
	}
}

func TestListenReopensOnceThenUnavailable(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	ws := f.open()
	start(t, ws)
	_ = f.dials.next(t).Close()
	_ = f.dials.next(t).Close()
	if got := readListen(t, ws); got["type"] != "unavailable" || got["reason"] != "service" {
		t.Fatalf("event = %v", got)
	}
	if f.dials.count() != 2 {
		t.Fatalf("dials = %d, want 2", f.dials.count())
	}
}

func TestListenQuotaErrorIsUnavailable(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	ws := f.open()
	start(t, ws)
	f.dials.next(t).events <- voicelive.Event{Kind: voicelive.Error, Reason: voicelive.ReasonQuota}
	if got := readListen(t, ws); got["type"] != "unavailable" || got["reason"] != "quota" {
		t.Fatalf("event = %v", got)
	}
}

func TestListenAudioLimit(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	f.handler.listenAudioLimit = 10
	ws := f.open()
	start(t, ws)
	vl := f.dials.next(t)
	_ = ws.WriteMessage(websocket.BinaryMessage, make([]byte, 8))
	_ = ws.WriteMessage(websocket.BinaryMessage, make([]byte, 8))
	if got := readListen(t, ws); got["type"] != "unavailable" || got["reason"] != "limit" {
		t.Fatalf("event = %v", got)
	}
	if vl.chunks() != 1 {
		t.Fatalf("chunks = %d, want only the one under the limit", vl.chunks())
	}
}

func TestListenClosesWhenSessionEnds(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	f.handler.listenRecheck = 20 * time.Millisecond
	ws := f.open()
	f.sessions.end()
	_ = ws.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, _, err := ws.ReadMessage()
	if !websocket.IsCloseError(err, websocket.CloseNormalClosure) {
		t.Fatalf("read = %v, want close 1000", err)
	}
}

// recheckAuth is the login behind an open listen socket; the test changes its answer while the socket streams.
type recheckAuth struct {
	mu    sync.Mutex
	user  authdomain.User
	err   error
	calls int
}

func (a *recheckAuth) Authenticate(context.Context, *http.Request) (authdomain.User, []string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.calls++
	return a.user, nil, a.err
}

func (a *recheckAuth) set(user authdomain.User, err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.user, a.err = user, err
}

func (a *recheckAuth) count() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.calls
}

// A socket that stays open is paid Azure streaming, so losing the login or the Admin switch ends both sides.
func TestListenRecheckEndsBothSides(t *testing.T) {
	for name, tc := range map[string]struct {
		lose func(f *listenFixture, auth *recheckAuth)
		code int
	}{
		"logged out": {func(_ *listenFixture, a *recheckAuth) { a.set(authdomain.User{}, authdomain.ErrInvalidSession) }, runtime.CloseSessionInvalid},
		"locked account": {func(_ *listenFixture, a *recheckAuth) {
			a.set(authdomain.User{}, apperror.New(apperror.CodeForbidden, "account is locked"))
		}, runtime.CloseSessionInvalid},
		"someone else's login":     {func(_ *listenFixture, a *recheckAuth) { a.set(authdomain.User{ID: uuid.New()}, nil) }, runtime.CloseSessionInvalid},
		"switched off by an Admin": {func(f *listenFixture, _ *recheckAuth) { f.enabled.Store(false) }, websocket.CloseNormalClosure},
	} {
		t.Run(name, func(t *testing.T) {
			f := newListenFixture(t, domain.TypePractice, true)
			f.handler.listenRecheck = 20 * time.Millisecond
			auth := &recheckAuth{user: f.user}
			f.handler.WithAuthenticator(auth)
			ws := f.open()
			start(t, ws)
			vl := f.dials.next(t)
			tc.lose(f, auth)
			_ = ws.SetReadDeadline(time.Now().Add(2 * time.Second))
			if _, _, err := ws.ReadMessage(); !websocket.IsCloseError(err, tc.code) {
				t.Fatalf("read = %v, want close %d", err, tc.code)
			}
			eventually(t, func() bool {
				vl.mu.Lock()
				defer vl.mu.Unlock()
				return vl.closed
			})
		})
	}
}

func TestListenSurvivesAnAuthOutage(t *testing.T) {
	f := newListenFixture(t, domain.TypePractice, true)
	f.handler.listenRecheck = 10 * time.Millisecond
	auth := &recheckAuth{user: f.user, err: authdomain.ErrUnavailable}
	f.handler.WithAuthenticator(auth)
	ws := f.open()
	start(t, ws)
	vl := f.dials.next(t)
	eventually(t, func() bool { return auth.count() >= 3 })
	vl.events <- voicelive.Event{Kind: voicelive.SpeechStarted}
	if got := readListen(t, ws); got["type"] != "speech.started" {
		t.Fatalf("event = %v, want the socket still relaying", got)
	}
}

// usageStore keeps the ledger rows the relay writes.
type usageStore struct {
	mu       sync.Mutex
	calls    []aiusage.Call
	finished []aiusage.Completion
}

func (s *usageStore) Insert(_ context.Context, c aiusage.Call) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls = append(s.calls, c)
	return nil
}
func (s *usageStore) Finish(_ context.Context, c aiusage.Completion) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.finished = append(s.finished, c)
	return nil
}
func (s *usageStore) Defer(context.Context, uuid.UUID, string) error { return nil }
func (s *usageStore) FindByRef(context.Context, string) (aiusage.Call, bool, error) {
	return aiusage.Call{}, false, nil
}

func TestListenRecordsAudioSeconds(t *testing.T) {
	store := &usageStore{}
	aiusage.SetDefault(aiusage.NewRecorder(store))
	t.Cleanup(func() { aiusage.SetDefault(nil) })
	f := newListenFixture(t, domain.TypePractice, true)
	ws := f.open()
	start(t, ws)
	vl := f.dials.next(t)
	_ = ws.WriteMessage(websocket.BinaryMessage, make([]byte, 32000))
	eventually(t, func() bool { return vl.chunks() == 1 })
	_ = ws.Close()
	eventually(t, func() bool {
		store.mu.Lock()
		defer store.mu.Unlock()
		return len(store.finished) == 1
	})
	call, done := store.calls[0], store.finished[0]
	if call.Task != "interview_listen" || call.Provider != "azure_voice_live" || call.InterviewID != f.id {
		t.Fatalf("call = %+v", call)
	}
	if len(done.Quantities) != 1 || done.Quantities[0].Meter != aiusage.AudioSeconds || done.Quantities[0].Thousandths != 1000 {
		t.Fatalf("quantities = %+v", done.Quantities)
	}
}
