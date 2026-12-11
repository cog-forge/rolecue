package benchmark

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/csv"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

const Dataset = "L2-ARCTIC v5.0"
const Source = "https://psi.engr.tamu.edu/l2-arctic-corpus/"

var selectionHeader = []string{"speaker", "clip_id", "l1", "terms", "replace_from", "replace_to", "correction_reason"}
var speakerID = regexp.MustCompile(`^[A-Z]{3,4}$`)
var clipID = regexp.MustCompile(`^arctic_[ab][0-9]{4}$`)
var languageID = regexp.MustCompile(`^[a-z]{2,3}$`)

type clip struct {
	speaker, sourceID, l1, condition      string
	terms, replaceFrom, replaceTo, reason string
	reference, markedTerms                []string
	termSpans                             []termSpan
	audio                                 []byte
	duration                              time.Duration
	seed                                  uint64
	sourceHash, audioHash, referenceHash  string
}

func (c clip) id() string { return c.speaker + "/" + c.sourceID + "/" + c.condition }

type Corpus struct {
	clips []clip
}

func (c Corpus) Size() int { return len(c.clips) }

func (c Corpus) Duration() time.Duration {
	var total time.Duration
	for _, item := range c.clips {
		total += item.duration
	}
	return total
}

// LoadCorpus stages both conditions locally before any provider requests can be made.
func LoadCorpus(root string, manifest io.Reader) (Corpus, error) {
	reader := csv.NewReader(manifest)
	header, err := reader.Read()
	if err != nil || !slices.Equal(header, selectionHeader) {
		return Corpus{}, fmt.Errorf("manifest header must be %s", strings.Join(selectionHeader, ","))
	}
	var corpus Corpus
	seen := make(map[string]bool)
	for line := 2; ; line++ {
		fields, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return Corpus{}, fmt.Errorf("manifest row %d: %w", line, err)
		}
		base := clip{speaker: fields[0], sourceID: fields[1], l1: fields[2], terms: fields[3], replaceFrom: fields[4], replaceTo: fields[5], reason: fields[6], condition: "original"}
		if !speakerID.MatchString(base.speaker) || !clipID.MatchString(base.sourceID) || !languageID.MatchString(base.l1) {
			return Corpus{}, fmt.Errorf("manifest row %d: invalid speaker, clip ID or L1 code", line)
		}
		if seen[base.id()] {
			return Corpus{}, fmt.Errorf("manifest row %d: duplicate clip %s", line, base.id())
		}
		seen[base.id()] = true
		if err := base.load(root); err != nil {
			return Corpus{}, fmt.Errorf("%s: %w", base.id(), err)
		}
		noisy := base
		noisy.condition = "pink_noise"
		seedHash := sha256.Sum256([]byte(noisy.id()))
		noisy.seed = binary.BigEndian.Uint64(seedHash[:8])
		noisy.audio, err = noisyWave(base.audio, noisy.seed)
		if err != nil {
			return Corpus{}, fmt.Errorf("%s: %w", noisy.id(), err)
		}
		noisy.audioHash = hash(noisy.audio)
		corpus.clips = append(corpus.clips, base, noisy)
	}
	if corpus.Size() == 0 {
		return Corpus{}, fmt.Errorf("manifest does not contain any clips")
	}
	return corpus, nil
}

func (c *clip) load(root string) error {
	file := filepath.Join(root, c.speaker, "wav", c.sourceID+".wav")
	audio, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	w, err := readWave(audio)
	if err != nil {
		return err
	}
	c.audio, c.duration = audio, w.duration()
	c.sourceHash = hash(audio)
	c.audioHash = c.sourceHash
	transcript, err := os.ReadFile(filepath.Join(root, c.speaker, "transcript", c.sourceID+".txt"))
	if err != nil {
		return err
	}
	reference := strings.TrimSpace(string(transcript))
	if c.replaceFrom != "" || c.replaceTo != "" || c.reason != "" {
		if c.replaceFrom == "" || c.reason == "" || strings.Count(reference, c.replaceFrom) != 1 {
			return fmt.Errorf("reference correction needs a unique source span and a reason")
		}
		reference = strings.Replace(reference, c.replaceFrom, c.replaceTo, 1)
	}
	c.reference = words(reference)
	if len(c.reference) == 0 || len(c.reference) > 800 {
		return fmt.Errorf("reference must contain between 1 and 800 words")
	}
	c.referenceHash = hash([]byte(strings.Join(c.reference, " ")))
	if c.terms != "" {
		for term := range strings.SplitSeq(c.terms, "|") {
			tokens := words(term)
			normalized := strings.Join(tokens, " ")
			if normalized == "" || slices.Contains(c.markedTerms, normalized) {
				return fmt.Errorf("marked terms must be nonempty and unique")
			}
			matches := spans(c.reference, tokens)
			if len(matches) == 0 {
				return fmt.Errorf("marked term is missing from the reference")
			}
			c.markedTerms = append(c.markedTerms, normalized)
			c.termSpans = append(c.termSpans, matches...)
		}
	}
	return nil
}

func hash(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
