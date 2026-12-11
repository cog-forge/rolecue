package benchmark

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"math/rand/v2"
	"time"
)

type wave struct {
	samples    []byte
	sampleRate int
	channels   int
}

// readWave accepts the 16-bit PCM WAV input used by L2-ARCTIC. Preserve all non-audio chunks.
func readWave(raw []byte) (wave, error) {
	if len(raw) < 12 || string(raw[:4]) != "RIFF" || string(raw[8:12]) != "WAVE" || uint64(binary.LittleEndian.Uint32(raw[4:8]))+8 != uint64(len(raw)) {
		return wave{}, errors.New("expected a RIFF/WAVE file")
	}
	var audio wave
	for data := raw[12:]; len(data) >= 8; {
		size := int(binary.LittleEndian.Uint32(data[4:8]))
		padded := size + size%2
		if padded > len(data)-8 {
			return wave{}, errors.New("truncated WAV chunk")
		}
		chunk := data[8 : 8+size]
		switch string(data[:4]) {
		case "fmt ":
			if len(chunk) < 16 || binary.LittleEndian.Uint16(chunk[:2]) != 1 || binary.LittleEndian.Uint16(chunk[14:16]) != 16 {
				return wave{}, errors.New("expected 16-bit PCM WAV")
			}
			audio.channels = int(binary.LittleEndian.Uint16(chunk[2:4]))
			audio.sampleRate = int(binary.LittleEndian.Uint32(chunk[4:8]))
		case "data":
			audio.samples = chunk
		}
		data = data[8+padded:]
	}
	if audio.channels < 1 || audio.channels > 2 || audio.sampleRate < 8000 || len(audio.samples) == 0 || len(audio.samples)%(2*audio.channels) != 0 {
		return wave{}, errors.New("invalid PCM WAV sample data")
	}
	return audio, nil
}

func (w wave) duration() time.Duration {
	return time.Duration(len(w.samples)/(2*w.channels)) * time.Second / time.Duration(w.sampleRate)
}

const noiseSNR = 10.0

// noisyWave mixes seeded pink noise at +10 dB SNR based on RMS over the full clip.
// Applying one gain to the final mix prevents clipping without changing the signal-to-noise ratio.
func noisyWave(raw []byte, seed uint64) ([]byte, error) {
	mixed := bytes.Clone(raw)
	w, err := readWave(mixed)
	if err != nil {
		return nil, err
	}
	random := rand.New(rand.NewPCG(seed, 390))
	noise := make([]float64, len(w.samples)/2)
	var pink [12]float64
	var signalPower, noisePower float64
	for i := range noise {
		if i%w.channels == 0 {
			// Refresh one of several octave bands each frame (Voss-McCartney pink noise).
			frame := i/w.channels + 1
			band := 0
			for frame%2 == 0 && band < len(pink)-1 {
				frame /= 2
				band++
			}
			pink[band] = 2*random.Float64() - 1
			noise[i] = 2*random.Float64() - 1
			for _, value := range pink {
				noise[i] += value
			}
		} else {
			noise[i] = noise[i-1]
		}
		sample := float64(int16(binary.LittleEndian.Uint16(w.samples[2*i:])))
		signalPower += sample * sample
		noisePower += noise[i] * noise[i]
	}
	if signalPower == 0 || noisePower == 0 {
		return nil, errors.New("cannot mix noise into a silent source")
	}
	noiseGain := math.Sqrt(signalPower/noisePower) * math.Pow(10, -noiseSNR/20)
	peak := 32767.0
	for i := range noise {
		sample := float64(int16(binary.LittleEndian.Uint16(w.samples[2*i:])))
		noise[i] = sample + noise[i]*noiseGain
		peak = math.Max(peak, math.Abs(noise[i]))
	}
	for i, sample := range noise {
		binary.LittleEndian.PutUint16(w.samples[2*i:], uint16(int16(math.Round(sample*32767/peak))))
	}
	return mixed, nil
}
