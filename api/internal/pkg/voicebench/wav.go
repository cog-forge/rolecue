package voicebench

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"time"
)

// Audio is mono 16-bit PCM.
type Audio struct {
	Rate    int
	Samples []int16
}

// ReadWAV reads a 16-bit PCM WAV file; stereo is mixed down to mono. Other chunks are skipped.
func ReadWAV(raw []byte) (Audio, error) {
	if len(raw) < 12 || string(raw[:4]) != "RIFF" || string(raw[8:12]) != "WAVE" {
		return Audio{}, errors.New("expected a RIFF/WAVE file")
	}
	var rate, channels int
	var data []byte
	for rest := raw[12:]; len(rest) >= 8; {
		size := int(binary.LittleEndian.Uint32(rest[4:8]))
		if size < 0 || size > len(rest)-8 {
			size = len(rest) - 8 // streamed WAVs may carry a bogus data size
		}
		chunk := rest[8 : 8+size]
		switch string(rest[:4]) {
		case "fmt ":
			if len(chunk) < 16 || binary.LittleEndian.Uint16(chunk[:2]) != 1 || binary.LittleEndian.Uint16(chunk[14:16]) != 16 {
				return Audio{}, errors.New("expected 16-bit PCM WAV")
			}
			channels = int(binary.LittleEndian.Uint16(chunk[2:4]))
			rate = int(binary.LittleEndian.Uint32(chunk[4:8]))
		case "data":
			data = chunk
		}
		next := 8 + size + size%2
		if next > len(rest) {
			break
		}
		rest = rest[next:]
	}
	if (channels != 1 && channels != 2) || rate < 8000 || len(data) < 2*channels {
		return Audio{}, errors.New("invalid PCM WAV")
	}
	n := len(data) / (2 * channels)
	out := Audio{Rate: rate, Samples: make([]int16, n)}
	for i := range n {
		sum := 0
		for c := range channels {
			sum += int(int16(binary.LittleEndian.Uint16(data[(i*channels+c)*2:])))
		}
		out.Samples[i] = int16(sum / channels)
	}
	return out, nil
}

// PCM returns little-endian 16-bit samples.
func (a Audio) PCM() []byte {
	out := make([]byte, 2*len(a.Samples))
	for i, s := range a.Samples {
		binary.LittleEndian.PutUint16(out[2*i:], uint16(s))
	}
	return out
}

// WAV returns a canonical mono WAV file.
func (a Audio) WAV() []byte {
	var b bytes.Buffer
	pcm := a.PCM()
	b.WriteString("RIFF")
	_ = binary.Write(&b, binary.LittleEndian, uint32(36+len(pcm)))
	b.WriteString("WAVEfmt ")
	_ = binary.Write(&b, binary.LittleEndian, uint32(16))
	_ = binary.Write(&b, binary.LittleEndian, uint16(1))
	_ = binary.Write(&b, binary.LittleEndian, uint16(1))
	_ = binary.Write(&b, binary.LittleEndian, uint32(a.Rate))
	_ = binary.Write(&b, binary.LittleEndian, uint32(a.Rate*2))
	_ = binary.Write(&b, binary.LittleEndian, uint16(2))
	_ = binary.Write(&b, binary.LittleEndian, uint16(16))
	b.WriteString("data")
	_ = binary.Write(&b, binary.LittleEndian, uint32(len(pcm)))
	b.Write(pcm)
	return b.Bytes()
}

// DurationMs is the length in whole milliseconds.
func (a Audio) DurationMs() int64 {
	if a.Rate == 0 {
		return 0
	}
	return int64(len(a.Samples)) * 1000 / int64(a.Rate)
}

// Duration is the length as a time.Duration.
func (a Audio) Duration() time.Duration { return time.Duration(a.DurationMs()) * time.Millisecond }

// msToSamples converts a duration in milliseconds to a sample count at the audio's rate.
func (a Audio) msToSamples(ms int64) int { return int(ms * int64(a.Rate) / 1000) }

// Resample converts to the given rate by averaging over the source window of each output sample
// (shortcut: a box filter, not a polyphase one; speech below 8 kHz is unaffected for the 16 and 24 kHz
// targets, upgrade if a target above half the source rate is ever needed).
func (a Audio) Resample(rate int) Audio {
	if rate == a.Rate || len(a.Samples) == 0 {
		return Audio{Rate: rate, Samples: append([]int16(nil), a.Samples...)}
	}
	ratio := float64(a.Rate) / float64(rate)
	n := int(float64(len(a.Samples)) / ratio)
	out := Audio{Rate: rate, Samples: make([]int16, n)}
	for i := range n {
		lo := float64(i) * ratio
		hi := lo + ratio
		if ratio < 1 { // upsample: linear interpolation
			j := int(lo)
			frac := lo - float64(j)
			s0 := float64(a.Samples[j])
			s1 := s0
			if j+1 < len(a.Samples) {
				s1 = float64(a.Samples[j+1])
			}
			out.Samples[i] = int16(s0 + (s1-s0)*frac)
			continue
		}
		start, end := int(lo), min(int(math.Ceil(hi)), len(a.Samples))
		sum := 0.0
		for _, s := range a.Samples[start:end] {
			sum += float64(s)
		}
		out.Samples[i] = int16(sum / float64(end-start))
	}
	return out
}

// Silence returns ms milliseconds of digital silence.
func Silence(rate int, ms int64) Audio {
	return Audio{Rate: rate, Samples: make([]int16, int(ms*int64(rate)/1000))}
}

// Concat joins clips of one rate.
func Concat(parts ...Audio) Audio {
	var out Audio
	for _, p := range parts {
		if out.Rate == 0 {
			out.Rate = p.Rate
		}
		out.Samples = append(out.Samples, p.Samples...)
	}
	return out
}

func clip16(v float64) int16 {
	return int16(math.Max(math.MinInt16, math.Min(math.MaxInt16, math.Round(v))))
}

// Gain scales by db decibels.
func (a Audio) Gain(db float64) Audio {
	f := math.Pow(10, db/20)
	out := Audio{Rate: a.Rate, Samples: make([]int16, len(a.Samples))}
	for i, s := range a.Samples {
		out.Samples[i] = clip16(float64(s) * f)
	}
	return out
}

// Mix adds other to a starting at offsetMs; the result is long enough for both.
func (a Audio) Mix(other Audio, offsetMs int64) Audio {
	start := a.msToSamples(offsetMs)
	n := max(len(a.Samples), start+len(other.Samples))
	out := Audio{Rate: a.Rate, Samples: make([]int16, n)}
	copy(out.Samples, a.Samples)
	for i, s := range other.Samples {
		out.Samples[start+i] = clip16(float64(out.Samples[start+i]) + float64(s))
	}
	return out
}

// rmsFrames returns the RMS of consecutive frames of frameMs milliseconds.
func (a Audio) rmsFrames(frameMs int) []float64 {
	size := a.Rate * frameMs / 1000
	if size == 0 {
		return nil
	}
	var out []float64
	for i := 0; i+size <= len(a.Samples); i += size {
		sum := 0.0
		for _, s := range a.Samples[i : i+size] {
			sum += float64(s) * float64(s)
		}
		out = append(out, math.Sqrt(sum/float64(size)))
	}
	return out
}
