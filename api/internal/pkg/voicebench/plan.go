package voicebench

import "fmt"

// work rate of every synthetic clip: 16 kHz is what the streaming arms send anyway.
const workRate = 16000

func tailed(a Audio) Audio { return Concat(a, Silence(a.Rate, TailMs)) }

// speech returns the clip up to just after the end of speech, without the silence tail.
func (c Clip) speech() Audio {
	n := min(len(c.Audio.Samples), c.Audio.msToSamples(c.EoSMs+100))
	return Audio{Rate: c.Audio.Rate, Samples: c.Audio.Samples[:n]}
}

// TechClip is one S4 clip: a technical script read by a synthetic voice.
func TechClip(i int, spoken Audio) Clip {
	a := spoken.Resample(workRate)
	s, e, _ := SpeechSpan(a)
	return Clip{ID: fmt.Sprintf("tech/%d", i+1), Group: "synthetic", Scenario: "S4", Audio: tailed(a),
		Reference: TechScripts[i].Text, StartMs: s, EoSMs: e, Synthetic: true}
}

// LongClip joins the given S2-style clips with 0.4–1.2 s gaps into one S3 answer.
func LongClip(id string, parts []Clip) Clip {
	var audio []Audio
	var gaps []int64
	refs := ""
	for i, p := range parts {
		audio = append(audio, p.speech())
		if i < len(parts)-1 {
			gaps = append(gaps, 400+int64(i%3)*400) // 400, 800, 1200 ms, repeating
		}
		if refs != "" {
			refs += " "
		}
		refs += p.Reference
	}
	a, s, e := LongAnswer(audio, gaps)
	return Clip{ID: id, Group: parts[0].Group, Scenario: "S3", Audio: tailed(a), Reference: refs, StartMs: s, EoSMs: e}
}

// OverlapClip is S5: the avatar is heard at gainDb through the microphone and the Candidate starts to talk at
// onsetMs. The marks are those of the Candidate's own speech.
func OverlapClip(avatar Audio, cand Clip, onsetMs int64, gainDb float64) Clip {
	speech := cand.speech().Resample(workRate)
	total := onsetMs + speech.DurationMs()
	echo := Echo(avatar.Resample(workRate), gainDb, 80)
	echo.Samples = echo.Samples[:min(len(echo.Samples), echo.msToSamples(total))]
	mic := echo.Mix(speech, onsetMs)
	return Clip{ID: "overlap/" + cand.ID, Group: cand.Group, Scenario: "S5", Audio: tailed(mic), Reference: cand.Reference,
		StartMs: onsetMs + cand.StartMs, EoSMs: onsetMs + cand.EoSMs, Synthetic: true}
}

// DistractorClips are the six S6 inputs that must not interrupt: nothing in them is an answer.
func DistractorClips(avatar, yeah Audio) []Clip {
	av := avatar.Resample(workRate)
	six := Audio{Rate: workRate, Samples: av.Samples[:min(len(av.Samples), av.msToSamples(6000))]}
	mk := func(id string, a Audio) Clip {
		a = a.Resample(workRate)
		return Clip{ID: "distractor/" + id, Group: "scenario", Scenario: "S6", Audio: tailed(a), StartMs: 0, EoSMs: a.DurationMs(), Synthetic: true}
	}
	return []Clip{
		mk("yeah", yeah),
		mk("noise-burst", Concat(Silence(workRate, 500), NoiseBurst(workRate, 300, SeedFor("burst")), Silence(workRate, 500))),
		mk("echo-12db", Echo(six, -12, 80)),
		mk("echo-20db", Echo(six, -20, 80)),
		mk("room-noise", RoomNoise(workRate, 4000, SeedFor("room"), 300)),
		mk("silence", Silence(workRate, 4000)),
	}
}

// PauseClip is S7: the answer with a pause of pauseMs inserted where the speaker would breathe.
func PauseClip(src Clip, pauseMs int64) Clip {
	a := src.speech().Resample(workRate)
	paused, eos := WithPause(a, pauseMs)
	return Clip{ID: fmt.Sprintf("pause-%d/%s", pauseMs, src.ID), Group: src.Group, Scenario: "S7", Audio: tailed(paused),
		Reference: src.Reference, StartMs: src.StartMs, EoSMs: eos, Synthetic: true}
}
