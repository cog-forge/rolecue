package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"sync"
	"time"

	"github.com/cog-forge/rolecue/api/internal/features/evaluation/domain"
	"github.com/cog-forge/rolecue/api/internal/pkg/llmerr"
	"github.com/google/uuid"
)

const (
	// gradeRetries is how many times one question's grading call is repeated after a transient provider
	// failure (every provider of the route timed out, answered 429 or 5xx, or the network failed). The repeats
	// belong to the call, not to the session: they never use one of the interview's evaluation attempts.
	gradeRetries = 2
	// gradeMinRemaining is the time a repeat needs left in the evaluation's own bound; the route splits its
	// 30 s budget between its providers, so less than this cannot complete a call.
	gradeMinRemaining = 15 * time.Second
	// gradeCacheTTL and gradeCacheMax bound the in-process memory of validated grades. It keeps the grades a
	// session earned while it ran (KAN-393: each core question is graded when it ends) and those of an evaluation
	// that failed on one question, so the end of the session or the next claim only grades what is missing. The
	// TTL outlasts a long practice session; it is a shortcut, never a source of truth.
	gradeCacheTTL = 6 * time.Hour
	gradeCacheMax = 4096
)

// defaultGradeRetry is the per-call retry policy of grading (KAN-383): transient provider failures and replies
// that could not be read, with a short capped backoff. One badly formed reply must not throw away the whole
// interview, and a fresh sample usually reads fine.
func defaultGradeRetry() llmerr.Policy {
	return llmerr.Policy{
		MaxRetries:   gradeRetries,
		Backoff:      llmerr.Exponential(time.Second, 4*time.Second),
		MinRemaining: gradeMinRemaining,
		Retryable:    llmerr.TransientOrInvalid,
	}
}

// gradeAttempt is one call per use; the call after maxRetries others is the last one and is judged leniently.
func (s *Scoring) gradeAttempt(input domain.QuestionGradeInput, maxRetries int) func(context.Context) (domain.QuestionGrade, error) {
	attempt := 0
	return func(ctx context.Context) (domain.QuestionGrade, error) {
		attempt++
		if attempt > maxRetries {
			ctx = withLenientEvidence(ctx)
		}
		return s.grader.GradeQuestion(ctx, input)
	}
}

type gradeKey struct {
	interview uuid.UUID
	position  int32
}

// gradeEntry is one grade, finished or still being made. done is closed when the call that made the entry
// finished; ok then says whether it produced a grade.
type gradeEntry struct {
	digest  [sha256.Size]byte
	done    chan struct{}
	ok      bool
	grade   domain.QuestionGrade
	expires time.Time
}

// gradeCache keeps the validated grades of sessions whose evaluation has not completed yet, and the grading
// calls still running for them, so a second caller joins a running call instead of paying for it again. An
// entry is used only for the same input (a digest of the question, its rubric criteria and its answers), so a
// grade is never applied to a different answer. Nothing in it is logged.
type gradeCache struct {
	mu      sync.Mutex
	now     func() time.Time
	entries map[gradeKey]*gradeEntry
}

func newGradeCache() *gradeCache {
	return &gradeCache{now: time.Now, entries: map[gradeKey]*gradeEntry{}}
}

func digestOf(in domain.QuestionGradeInput) ([sha256.Size]byte, bool) {
	raw, err := json.Marshal(in)
	if err != nil {
		return [sha256.Size]byte{}, false
	}
	return sha256.Sum256(raw), true
}

// usable reports whether e can stand for a grade of the input with digest: running, or finished well and fresh.
func (e *gradeEntry) usable(digest [sha256.Size]byte, now time.Time) bool {
	if e.digest != digest {
		return false
	}
	select {
	case <-e.done:
		return e.ok && e.expires.After(now)
	default:
		return true
	}
}

// begin claims the grading of in. It returns started=false when a fresh grade or a running call for the same
// input exists (wait for it instead). Otherwise the caller grades and must call finish exactly once: a grade is
// kept, an error drops the entry so the next caller grades again.
func (c *gradeCache) begin(interview uuid.UUID, in domain.QuestionGradeInput) (finish func(domain.QuestionGrade, error), started bool) {
	digest, ok := digestOf(in)
	if !ok {
		return func(domain.QuestionGrade, error) {}, true
	}
	key := gradeKey{interview, in.QuestionPosition}
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	if existing, found := c.entries[key]; found && existing.usable(digest, now) {
		return nil, false
	}
	c.makeRoom(now)
	entry := &gradeEntry{digest: digest, done: make(chan struct{})}
	c.entries[key] = entry
	return func(grade domain.QuestionGrade, err error) {
		c.mu.Lock()
		defer c.mu.Unlock()
		if err == nil {
			entry.ok, entry.grade, entry.expires = true, grade, c.now().Add(gradeCacheTTL)
		} else if c.entries[key] == entry {
			delete(c.entries, key)
		}
		close(entry.done)
	}, true
}

// wait returns the grade of in: a fresh one at once, or the result of a running call for the same input, waited
// for within ctx. It reports false when there is none, the running call failed, or ctx ended first.
func (c *gradeCache) wait(ctx context.Context, interview uuid.UUID, in domain.QuestionGradeInput) (domain.QuestionGrade, bool) {
	digest, ok := digestOf(in)
	if !ok {
		return domain.QuestionGrade{}, false
	}
	c.mu.Lock()
	entry, found := c.entries[gradeKey{interview, in.QuestionPosition}]
	c.mu.Unlock()
	if !found || entry.digest != digest {
		return domain.QuestionGrade{}, false
	}
	select {
	case <-entry.done:
	case <-ctx.Done():
		return domain.QuestionGrade{}, false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !entry.ok || !entry.expires.After(c.now()) {
		return domain.QuestionGrade{}, false
	}
	return entry.grade, true
}

// get returns a fresh finished grade of in without waiting.
func (c *gradeCache) get(interview uuid.UUID, in domain.QuestionGradeInput) (domain.QuestionGrade, bool) {
	digest, ok := digestOf(in)
	if !ok {
		return domain.QuestionGrade{}, false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, found := c.entries[gradeKey{interview, in.QuestionPosition}]
	if !found || entry.digest != digest {
		return domain.QuestionGrade{}, false
	}
	select {
	case <-entry.done:
		if entry.ok && entry.expires.After(c.now()) {
			return entry.grade, true
		}
	default:
	}
	return domain.QuestionGrade{}, false
}

// put stores a finished grade of in.
func (c *gradeCache) put(interview uuid.UUID, in domain.QuestionGradeInput, grade domain.QuestionGrade) {
	c.mu.Lock()
	delete(c.entries, gradeKey{interview, in.QuestionPosition})
	c.mu.Unlock()
	if finish, started := c.begin(interview, in); started {
		finish(grade, nil)
	}
}

// makeRoom drops expired grades, then other finished grades, until a new entry fits. A running call is never
// dropped: its caller still holds finish. Called with c.mu held.
func (c *gradeCache) makeRoom(now time.Time) {
	if len(c.entries) < gradeCacheMax {
		return
	}
	finished := func(e *gradeEntry) bool {
		select {
		case <-e.done:
			return true
		default:
			return false
		}
	}
	for key, entry := range c.entries {
		if finished(entry) && !entry.expires.After(now) {
			delete(c.entries, key)
		}
	}
	for key, entry := range c.entries {
		if len(c.entries) < gradeCacheMax {
			return
		}
		if finished(entry) {
			delete(c.entries, key)
		}
	}
}

// forget drops everything kept for a session, once its evaluation is saved.
func (c *gradeCache) forget(interview uuid.UUID) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for key := range c.entries {
		if key.interview == interview {
			delete(c.entries, key)
		}
	}
}

// size is the number of entries kept, finished or running.
func (c *gradeCache) size() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.entries)
}
