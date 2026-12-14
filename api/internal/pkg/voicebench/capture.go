package voicebench

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// Record kinds in the capture file.
const (
	KindMeta  = "meta"
	KindRun   = "run"
	KindTTS   = "tts"
	KindProbe = "probe"
	KindSpend = "spend"
	// KindDiscard removes the earlier runs of an arm and scenario: a run made invalid by a harness bug. The
	// money they cost stays in the spend records.
	KindDiscard = "discard"
)

// Meta pins what produced a run so the report can state it.
type Meta struct {
	RunID, Date, GitSHA                string
	SpeechRegion, FoundryHost          string
	STTAPIVersion, VoiceLiveAPIVersion string
	VoiceLiveModel, VoiceLiveVoice     string
	VoiceLiveTier, TTSVoice            string
	SDKBuilt                           bool
	TTSPathInRuntime                   string // what the production Dockerfile builds: rest or sdk
	Caps                               Caps
	PriceDate, PriceSource             string
	RTTSpeechMs, RTTFoundryMs          int64
	Notes                              []string
}

// Probe is the result of the Phase 0 checks.
type Probe struct {
	Name   string
	OK     bool
	Detail string // classified facts only, never provider text or secrets
}

// Spend is one entry of the running tally.
type Spend struct {
	Label        string
	AudioSeconds float64
	Characters   int
	USD          float64
}

// Capture appends records to a private JSON-lines file (mode 0600) after every call, so an interrupted run
// loses nothing and -replay can rebuild the report without provider calls.
type Capture struct {
	mu sync.Mutex
	f  *os.File
}

type envelope struct {
	Kind string          `json:"kind"`
	Data json.RawMessage `json:"data"`
}

// OpenCapture creates or appends to path; the directory is created with mode 0700.
func OpenCapture(path string) (*Capture, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	return &Capture{f: f}, nil
}

// Write appends one record.
func (c *Capture) Write(kind string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	line, _ := json.Marshal(envelope{Kind: kind, Data: data})
	c.mu.Lock()
	defer c.mu.Unlock()
	_, err = c.f.Write(append(line, '\n'))
	return err
}

// Close closes the file.
func (c *Capture) Close() error { return c.f.Close() }

// Data is everything a capture holds.
type Data struct {
	Meta   Meta
	Runs   []Run
	TTS    []TTSRun
	Probes []Probe
	Spend  []Spend
	// Discarded lists the arm/scenario pairs removed from Runs, so the report can say so.
	Discarded []string
}

// Discard names the runs to remove.
type Discard struct{ Arm, Scenario, Reason string }

// ReadCapture loads a capture file. Later meta records overwrite earlier ones field by field only through
// the last record, so write the final meta last.
func ReadCapture(path string) (Data, error) {
	f, err := os.Open(path)
	if err != nil {
		return Data{}, err
	}
	defer func() { _ = f.Close() }()
	var d Data
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 64<<20)
	for n := 1; sc.Scan(); n++ {
		var e envelope
		if err := json.Unmarshal(sc.Bytes(), &e); err != nil {
			return Data{}, fmt.Errorf("capture line %d: %w", n, err)
		}
		switch e.Kind {
		case KindMeta:
			err = json.Unmarshal(e.Data, &d.Meta)
		case KindRun:
			var r Run
			if err = json.Unmarshal(e.Data, &r); err == nil {
				d.Runs = append(d.Runs, r)
			}
		case KindTTS:
			var r TTSRun
			if err = json.Unmarshal(e.Data, &r); err == nil {
				d.TTS = append(d.TTS, r)
			}
		case KindProbe:
			var p Probe
			if err = json.Unmarshal(e.Data, &p); err == nil {
				d.Probes = append(d.Probes, p)
			}
		case KindDiscard:
			var x Discard
			if err = json.Unmarshal(e.Data, &x); err == nil {
				kept := d.Runs[:0]
				removed := 0
				for _, r := range d.Runs {
					if r.Arm == x.Arm && r.Scenario == x.Scenario {
						removed++
						continue
					}
					kept = append(kept, r)
				}
				d.Runs = kept
				d.Discarded = append(d.Discarded, fmt.Sprintf("%s %s: %d runs discarded (%s)", x.Arm, x.Scenario, removed, x.Reason))
			}
		case KindSpend:
			var s Spend
			if err = json.Unmarshal(e.Data, &s); err == nil {
				d.Spend = append(d.Spend, s)
			}
		}
		if err != nil {
			return Data{}, fmt.Errorf("capture line %d: %w", n, err)
		}
	}
	return d, sc.Err()
}
