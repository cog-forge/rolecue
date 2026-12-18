package runtime

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/interview/domain"
	"github.com/google/uuid"
)

// errShuttingDown refuses a new connection while the API stops.
var errShuttingDown = errors.New("live interviews are shutting down")

// Hub keeps the in-process state of each live session: the stream that numbers its messages, the ids of
// the commands it accepted, the lock that serializes its turns, and the one socket that drives it. It is
// memory only and fits a single API instance; everything a session needs to recover is in the database.
type Hub struct {
	mu       sync.Mutex
	streams  map[uuid.UUID]*sessionStream
	closing  bool
	shutdown chan struct{}
	active   sync.WaitGroup
	now      func() time.Time
}

// NewHub returns an empty hub.
func NewHub() *Hub {
	return &Hub{streams: make(map[uuid.UUID]*sessionStream), shutdown: make(chan struct{}), now: time.Now}
}

// sessionStream is the hub state of one session.
type sessionStream struct {
	id  string
	seq atomic.Int64
	// turn serializes the turn work of the session (deliver, answer, complete) across the sockets of this
	// process, so a socket that takes over waits for the answer its predecessor is still storing.
	turn sync.Mutex
	// greeted is set, under turn, once the Candidate said they are ready after the opening greeting, so a
	// reconnect goes straight to the question. It lives as long as the stream: a session whose stream
	// expired (or an API restart) before its first answer is greeted again.
	greeted bool
	// lastReaction is the reaction line spoken last, under turn, so the next one differs. It is not
	// persisted: a stream that expired restarts without memory, and a repeat then is harmless.
	lastReaction string
	// reverseDraft is a spoken reverse question under review (KAN-416), under turn. It is never stored: a
	// reverse question is not an answer, so it lives as long as the stream.
	reverseDraft *domain.AnswerDraft
	// repeats counts the repeats asked on this stream, under turn: it picks the next lead-in line.
	repeats int
	// positionRepeats counts repeats per question position, under turn, for turn_telemetry.
	positionRepeats map[int32]int
	// clarifies counts the clarifications asked on this stream, under turn: it picks the next lead-in line.
	clarifies int
	// nudges counts the nudges said per question position, under turn, so a reconnect does not start over.
	nudges          map[int32]int
	deviceReminders int
	// nudgeTurns counts the nudges said per attempt, under turn: it picks the next line of that group.
	nudgeTurns [domain.MaxNudges]int

	// The fields below are guarded by Hub.mu.
	current    *lease
	attached   int
	everJoined bool
	detachedAt time.Time

	seenMu sync.Mutex
	seen   map[string]struct{}
	order  []string
}

// lease is one socket's hold on a session stream. ended closes when the session ended outside this
// socket (the Candidate left over REST, another instance, or the System Handler abandoned it).
type lease struct {
	stream          *sessionStream
	superseded      chan struct{}
	ended           chan struct{}
	endOnce         sync.Once
	resumed         bool
	resumedConsumed bool
}

func (l *lease) end() { l.endOnce.Do(func() { close(l.ended) }) }

func (s *sessionStream) nextSeq() int64 { return s.seq.Add(1) }

// accepted reports whether a command id was already accepted for the session.
func (s *sessionStream) accepted(id string) bool {
	s.seenMu.Lock()
	defer s.seenMu.Unlock()
	_, ok := s.seen[id]
	return ok
}

// accept remembers a command id, forgetting the oldest beyond rememberedCommandIDs.
func (s *sessionStream) accept(id string) {
	if id == "" {
		return
	}
	s.seenMu.Lock()
	defer s.seenMu.Unlock()
	if _, ok := s.seen[id]; ok {
		return
	}
	s.seen[id] = struct{}{}
	s.order = append(s.order, id)
	if len(s.order) > rememberedCommandIDs {
		delete(s.seen, s.order[0])
		s.order = s.order[1:]
	}
}

// attach gives a new socket the session's stream. An older socket of the same session is superseded:
// its superseded channel closes and it must stop. Streams idle longer than streamRetention are dropped.
func (h *Hub) attach(sessionID uuid.UUID) (*lease, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closing {
		return nil, errShuttingDown
	}
	now := h.now()
	for id, stream := range h.streams {
		if stream.attached == 0 && now.Sub(stream.detachedAt) > streamRetention {
			delete(h.streams, id)
		}
	}
	stream, ok := h.streams[sessionID]
	if !ok {
		stream = &sessionStream{
			id:              uuid.NewString(),
			seen:            make(map[string]struct{}),
			positionRepeats: make(map[int32]int),
			nudges:          make(map[int32]int),
		}
		h.streams[sessionID] = stream
	}
	if stream.current != nil {
		close(stream.current.superseded)
	}
	l := &lease{stream: stream, superseded: make(chan struct{}), ended: make(chan struct{}), resumed: stream.everJoined}
	stream.current = l
	stream.attached++
	stream.everJoined = true
	h.active.Add(1)
	return l, nil
}

// SessionEnded tells the socket that drives a session, if this process has one, that the session ended,
// so it reports the end and closes. It never blocks. A socket on another instance learns it at its next
// command (the service refuses an ended session), and a socket that connects later is told on connect.
func (h *Hub) SessionEnded(sessionID uuid.UUID) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if stream, ok := h.streams[sessionID]; ok && stream.current != nil {
		stream.current.end()
	}
}

// release ends a socket's hold. The stream stays for streamRetention so a reconnect keeps its sequence.
func (h *Hub) release(l *lease) {
	h.mu.Lock()
	defer h.mu.Unlock()
	stream := l.stream
	if stream.current == l {
		stream.current = nil
	}
	stream.attached--
	if stream.attached == 0 {
		stream.detachedAt = h.now()
	}
	h.active.Done()
}

// Shutdown closes every live socket with 1001 and waits, until ctx ends, for their in-flight answers to
// be stored. New connections are refused from now on.
func (h *Hub) Shutdown(ctx context.Context) error {
	h.mu.Lock()
	if !h.closing {
		h.closing = true
		close(h.shutdown)
	}
	h.mu.Unlock()
	done := make(chan struct{})
	go func() {
		h.active.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
