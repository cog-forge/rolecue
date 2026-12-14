package voicebench

import (
	"math"
	"math/rand/v2"
)

// LongAnswer joins clips with the given gaps (milliseconds) into one answer. gaps has len(parts)-1 entries.
// It returns the audio and the start and end of speech of the whole.
func LongAnswer(parts []Audio, gapsMs []int64) (Audio, int64, int64) {
	var seq []Audio
	for i, p := range parts {
		seq = append(seq, p)
		if i < len(gapsMs) {
			seq = append(seq, Silence(p.Rate, gapsMs[i]))
		}
	}
	a := Concat(seq...)
	start, end, _ := SpeechSpan(a)
	return a, start, end
}

// WithPause inserts pauseMs of silence at the quietest 100 ms window in the middle of the speech, which is
// where a speaker would pause, and returns the new audio and its speech end.
func WithPause(a Audio, pauseMs int64) (Audio, int64) {
	start, end, _ := SpeechSpan(a)
	lo := start + (end-start)*30/100
	hi := start + (end-start)*70/100
	frames := a.rmsFrames(20)
	bestFrame, best := int(lo/20), math.MaxFloat64
	for i := int(lo / 20); i+5 < len(frames) && int64(i*20) < hi; i++ {
		sum := 0.0
		for _, f := range frames[i : i+5] {
			sum += f
		}
		if sum < best {
			best, bestFrame = sum, i
		}
	}
	cut := bestFrame*20 + 50 // the middle of the quiet window
	at := a.msToSamples(int64(cut))
	out := Concat(Audio{Rate: a.Rate, Samples: a.Samples[:at]}, Silence(a.Rate, pauseMs), Audio{Rate: a.Rate, Samples: a.Samples[at:]})
	_, newEnd, _ := SpeechSpan(out)
	return out, newEnd
}

// Echo is the avatar's own audio coming back through the microphone: attenuated and delayed.
func Echo(avatar Audio, gainDb float64, delayMs int64) Audio {
	return Concat(Silence(avatar.Rate, delayMs), avatar.Gain(gainDb))
}

// NoiseBurst is a short decaying white-noise burst, a labelled proxy for a cough or a knock.
func NoiseBurst(rate int, ms int64, seed uint64) Audio {
	r := rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15))
	a := Audio{Rate: rate, Samples: make([]int16, int(ms)*rate/1000)}
	for i := range a.Samples {
		decay := math.Exp(-4 * float64(i) / float64(len(a.Samples)))
		a.Samples[i] = clip16((r.Float64()*2 - 1) * 12000 * decay)
	}
	return a
}

// RoomNoise is steady low-pass noise at roughly the given RMS level.
func RoomNoise(rate int, ms int64, seed uint64, rms float64) Audio {
	r := rand.New(rand.NewPCG(seed, seed^0xdeadbeefcafef00d))
	a := Audio{Rate: rate, Samples: make([]int16, int(ms)*rate/1000)}
	prev := 0.0
	for i := range a.Samples {
		prev = 0.95*prev + 0.05*(r.Float64()*2-1)
		a.Samples[i] = clip16(prev * rms * 6)
	}
	return a
}
