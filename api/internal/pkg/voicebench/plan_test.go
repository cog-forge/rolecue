package voicebench

import "testing"

func TestScenarioClips(t *testing.T) {
	cand := testClip()
	avatar := tone(24000, 8000, 5000)
	o := OverlapClip(avatar, cand, 3000, -20)
	if o.StartMs < 3000 || o.EoSMs < 3000+cand.EoSMs-50 || o.Audio.DurationMs() < o.EoSMs+TailMs-100 {
		t.Fatalf("overlap marks %d %d dur %d", o.StartMs, o.EoSMs, o.Audio.DurationMs())
	}
	d := DistractorClips(avatar, tone(24000, 400, 4000))
	if len(d) != 6 {
		t.Fatalf("want 6 distractors, got %d", len(d))
	}
	for _, c := range d {
		if c.Reference != "" || c.Scenario != "S6" || c.Audio.Rate != 16000 || c.Audio.DurationMs() < TailMs {
			t.Fatalf("bad distractor %+v", c.ID)
		}
	}
	if _, _, ok := SpeechSpan(d[5].Audio); ok {
		t.Fatal("the silence distractor must hold no speech")
	}
	p := PauseClip(cand, 1500)
	if p.EoSMs < cand.EoSMs+1400 || p.Reference != cand.Reference {
		t.Fatalf("pause eos %d vs %d", p.EoSMs, cand.EoSMs)
	}
	long := LongClip("long/x", []Clip{cand, cand, cand})
	if long.Reference != cand.Reference+" "+cand.Reference+" "+cand.Reference || long.EoSMs < 3*800 {
		t.Fatalf("long %+v", long.EoSMs)
	}
	tc := TechClip(0, tone(24000, 2000, 7000))
	if tc.Reference != TechScripts[0].Text || tc.Audio.Rate != 16000 || !tc.Synthetic {
		t.Fatal("tech clip")
	}
}
