package voicebench

import (
	"context"
	"sync"
	"time"
)

// Clock is the time source of the live arms; tests replace it so no test sleeps.
type Clock struct {
	Now   func() time.Time
	Sleep func(context.Context, time.Duration)
}

// RealClock is the monotonic wall clock.
func RealClock() Clock { return Clock{Now: time.Now, Sleep: sleepCtx} }

// Stopwatch reads milliseconds since the first audio chunk of a run, which is the clip clock: the clip's
// own marks (start and end of speech) are on the same axis.
type Stopwatch struct {
	mu    sync.Mutex
	t0    time.Time
	clock Clock
}

// NewStopwatch returns a stopwatch that reads 0 until Start.
func NewStopwatch(c Clock) *Stopwatch { return &Stopwatch{clock: c} }

// Start fixes the origin.
func (s *Stopwatch) Start() {
	s.mu.Lock()
	s.t0 = s.clock.Now()
	s.mu.Unlock()
}

// Ms is the time since Start in milliseconds, 0 before Start.
func (s *Stopwatch) Ms() int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.t0.IsZero() {
		return 0
	}
	return s.clock.Now().Sub(s.t0).Milliseconds()
}

// Pace writes pcm in chunks of chunkMs at real time: chunk i is written at origin + i*chunkMs, so the
// provider hears speech at the speed of a microphone and drift does not accumulate. sw.Start is called
// just before the first chunk. bytesPerSec is rate*2 for 16-bit mono.
func Pace(ctx context.Context, pcm []byte, bytesPerSec, chunkMs int, c Clock, sw *Stopwatch, write func([]byte) error) error {
	size := bytesPerSec * chunkMs / 1000
	size -= size % 2
	origin := c.Now()
	for i := 0; i*size < len(pcm); i++ {
		if wait := origin.Add(time.Duration(i*chunkMs) * time.Millisecond).Sub(c.Now()); wait > 0 {
			c.Sleep(ctx, wait)
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if i == 0 {
			sw.Start()
		}
		end := min((i+1)*size, len(pcm))
		if err := write(pcm[i*size : end]); err != nil {
			return err
		}
	}
	return nil
}
