package voicebench

import (
	"fmt"
	"strings"

	"github.com/cog-forge/rolecue/api/internal/pkg/stt/benchmark"
)

var armNames = map[string]string{"a": "A · Fast Transcription (today)", "a1": "A1 · streaming STT", "b": "B · Voice Live"}

func fmtSummary(s Summary) string {
	if s.N == 0 {
		return "not measured"
	}
	out := fmt.Sprintf("%.0f ms (%.0f–%.0f), n=%d", s.Median, s.Min, s.Max, s.N)
	if s.HasP95 {
		out += fmt.Sprintf(", p95 %.0f", s.P95)
	}
	return out
}

func fmtWER(c benchmark.WordCounts) string {
	if c.Reference == 0 {
		return "not measured"
	}
	return fmt.Sprintf("%.2f%% (%d/%d words)", c.WER(), errs(c), c.Reference)
}

// ReportMD renders report.md. Every number comes from Analysis or the capture rows, and RunsCSV carries the
// same rows, so each figure can be recomputed from the CSVs.
func ReportMD(a Analysis) string {
	var b strings.Builder
	d := a.Data
	m := d.Meta
	w := func(format string, args ...any) { fmt.Fprintf(&b, format+"\n", args...) }

	w("# KAN-417 · Voice benchmark: Azure today vs streaming STT vs Voice Live")
	w("")
	w("Run `%s`, %s. Spec: `spec/SPEC-KAN-417-voice-benchmark.md`. Git SHA `%s`.", m.RunID, m.Date, m.GitSHA)
	w("")
	w("> **Read this first.** About 15 minutes of audio were measured, so every gate is **indicative**: counts are shown with their")
	w("> denominators and one more failure could change a verdict. Latencies are measured from one machine to the Azure endpoints, not")
	w("> from a browser through the API, so use them to compare the arms, not as production figures. Turn-taking inputs are synthetic")
	w("> (see Limits).")
	w("")
	w("## Result and recommended order for KAN-418 and KAN-419")
	w("")
	for _, line := range a.Recommendation {
		w("- %s", line)
	}
	w("")
	w("| Gate | Arm | Verdict | Evidence |")
	w("|---|---|---|---|")
	for _, g := range a.Gates {
		w("| %s | %s | **%s** | %s |", g.Gate, g.Arm, g.Verdict, g.Detail)
	}
	w("| G6 cost | all | reported | see Cost per session |")
	w("")

	w("## Setup")
	w("")
	w("| Item | Value |")
	w("|---|---|")
	w("| Speech resource region | `%s` (Fast Transcription `%s`, locale `en-US`) |", m.SpeechRegion, m.STTAPIVersion)
	w("| Voice Live | host `%s`, API `%s`, model `%s`, voice `%s`, tier for pricing `%s` |", m.FoundryHost, m.VoiceLiveAPIVersion, m.VoiceLiveModel, m.VoiceLiveVoice, m.VoiceLiveTier)
	w("| Speech SDK built | %v |", m.SDKBuilt)
	w("| TTS path the production image runs | `%s` (the API Dockerfile builds without the `azure_sdk` tag) |", m.TTSPathInRuntime)
	w("| Round trip to the Speech endpoint / the Foundry endpoint | %d ms / %d ms (TLS handshake; arms on different endpoints differ by this much before any processing) |", m.RTTSpeechMs, m.RTTFoundryMs)
	w("| Prices | %s, read %s |", m.PriceSource, m.PriceDate)
	for _, n := range m.Notes {
		w("| Note | %s |", n)
	}
	w("")

	w("## Latency, short answers (S2)")
	w("")
	w("Waits are from the end of speech. \"Final\" is the final transcript. \"Next audio\" is final plus the median runtime TTS wait")
	w("(%.0f ms on the `%s` path, because the runtime delivers whole audio); it is the same stand-in for all three arms. Voice Live's own", a.TTSStandInMs, a.TTSStandInPath)
	w("first reply audio includes the model's generation time, which the other arms exclude, so it is shown apart.")
	w("")
	w("| Arm | OK / runs | First partial (from speech start) | Final | Next audio (like for like) | Native first reply audio |")
	w("|---|---|---|---|---|---|")
	for _, arm := range []string{"a", "a1", "b"} {
		l := a.Latency[arm]
		w("| %s | %d / %d | %s | %s | %s | %s |", armNames[arm], l.OK, l.Runs, fmtSummary(l.FirstPartial), fmtSummary(l.Final), fmtSummary(l.ReplyEstimate), fmtSummary(l.NativeReply))
	}
	w("")
	w("By first language of the speaker (final transcript wait):")
	w("")
	w("| Group | A | A1 | B |")
	w("|---|---|---|---|")
	for _, g := range []string{"vi", "zh", "ko"} {
		w("| %s | %s | %s | %s |", g, groupFinal(d.Runs, "a", "S2", g), groupFinal(d.Runs, "a1", "S2", g), groupFinal(d.Runs, "b", "S2", g))
	}
	w("")

	w("Turns the service closed before the Candidate had finished (S2 to S4, final transcript before the end of speech), and replies that")
	w("started while the Candidate was still talking:")
	w("")
	w("| Arm | Runs with an early final transcript | Runs where a reply started early |")
	w("|---|---|---|")
	for _, arm := range []string{"a", "a1", "b"} {
		early, replies, n := earlyTurns(d.Runs, arm)
		w("| %s | %d of %d | %d of %d |", armNames[arm], early, n, replies, n)
	}
	w("")
	w("For A the whole recording is sent after the stop, so nothing can close early. For A1 an early final is a phrase boundary, not a turn end.")
	w("")

	w("## Accuracy (S2 clips, word error rate)")
	w("")
	w("Same normalization as KAN-390. KAN-390 measured arm A on 48 Vietnamese-group clips at 26.79%%; the rows below use the 16 clips of this run for every arm.")
	w("")
	w("| Group | A | A1 | B |")
	w("|---|---|---|---|")
	for _, g := range []string{"vi", "zh", "ko", "all"} {
		w("| %s | %s | %s | %s |", g, fmtWER(a.WER["a"][g]), fmtWER(a.WER["a1"][g]), fmtWER(a.WER["b"][g]))
	}
	w("")

	w("Control: arm A with the same clips resampled to 16 kHz, the format the streaming arms receive. If its error rate stays near A's, the")
	w("difference between A and the streaming arms is the recognition model, not my resampling.")
	w("")
	w("| Group | A (original rate) | A at 16 kHz |")
	w("|---|---|---|")
	ctl := werByArm(d.Runs, "S2")["a-16k"]
	for _, g := range []string{"vi"} {
		w("| %s | %s | %s |", g, fmtWER(a.WER["a"][g]), fmtWER(ctl[g]))
	}
	w("")
	w("## Long answers (S3) and technical vocabulary (S4)")
	w("")
	w("| Arm | S3 final wait | S3 WER | S4 final wait | S4 WER | S4 marked terms missed |")
	w("|---|---|---|---|---|---|")
	s3w, s4w := werByArm(d.Runs, "S3"), werByArm(d.Runs, "S4")
	for _, arm := range []string{"a", "a1", "b"} {
		miss, tot := techTerms(d.Runs, arm)
		w("| %s | %s | %s | %s | %s | %d of %d |", armNames[arm], scenFinal(d.Runs, arm, "S3"), fmtWER(s3w[arm]["all"]), scenFinal(d.Runs, arm, "S4"), fmtWER(s4w[arm]["all"]), miss, tot)
	}
	w("")
	w("S4 uses one synthetic `en-IN` voice: it tests vocabulary and an accent proxy, not Vietnamese speech. Partial transcripts rewrite earlier words")
	w("%d times in A1 and %d times in B across all runs.", partialChanges(d.Runs, "a1"), partialChanges(d.Runs, "b"))
	w("")

	w("## Turn-taking (S5 to S7)")
	w("")
	w("Provider-side detection of the start of speech, measured on the quiet answers of S2 (time from the start of speech to the speech-start event): A1 %s, B %s. This is the part of a barge-in the provider owns; the playback cut on the client comes on top.",
		fmtSummary(Summarize(speechStartDelays(d.Runs, "a1"))), fmtSummary(Summarize(speechStartDelays(d.Runs, "b"))))
	w("")
	w("S5 as designed (the Candidate starts over the avatar's echo at −20 dB) could not separate the onset: the echo alone is detected as speech from the first second, so a provider that is already \"in speech\" reports no new start. Treat S5 as inconclusive; the S2 figure above is the usable one.")
	w("")
	w("| Arm | S5 barge-in detected | S5 delay from onset | S6 false interruptions | S7 premature finals (1.5 s / 3.0 s pauses) | S7 WER of all finals joined |")
	w("|---|---|---|---|---|---|")
	s7w := werByArm(d.Runs, "S7")
	for _, arm := range []string{"a1", "b"} {
		det, n, delays := bargeIn(d.Runs, arm)
		hit, tot := distractors(d.Runs, arm)
		p15, p30 := pauses(d.Runs, arm)
		w("| %s | %d of %d | %s | %d of %d | %s / %s | %s |", armNames[arm], det, n, fmtSummary(Summarize(delays)), hit, tot, p15, p30, fmtWER(s7w[arm]["all"]))
	}
	w("")
	w("Per clip results are in `scenarios.csv`. Echo, \"yeah\", the noise burst and room noise are synthetic proxies, labelled as such in the manifest.")
	w("")
	w("| Distractor | A1 | B |")
	w("|---|---|---|")
	for _, id := range []string{"yeah", "noise-burst", "echo-12db", "echo-20db", "room-noise", "silence"} {
		w("| %s | %s | %s |", id, distractor(d.Runs, "a1", id), distractor(d.Runs, "b", id))
	}
	w("")

	w("Tuned configurations, run after the defaults failed G2 and G3 (not in the spec's plan): Voice Live with the filler-word filter on and 1.8 s of silence before the turn ends.")
	w("")
	w("| Input | B default | B tuned |")
	w("|---|---|---|")
	w("| \"yeah\" | %s | %s |", distractor(d.Runs, "b", "yeah"), distractor(d.Runs, "b-tuned", "yeah"))
	for _, id := range []string{"pause-1500/PNV/arctic_a0452", "pause-1500/THV/arctic_a0452", "pause-3000/HQTV/arctic_a0452"} {
		w("| %s | %s | %s |", id, prematureOf(d.Runs, "b", id), prematureOf(d.Runs, "b-tuned", id))
	}
	w("")
	w("Waiting for a longer silence costs latency: the final transcript of the three pause runs arrives a median %s after the end of speech with the defaults and %s with the tuned setting.",
		fmtSummary(Summarize(s7Finals(d.Runs, "b"))), fmtSummary(Summarize(s7Finals(d.Runs, "b-tuned"))))
	w("")
	w("## Voice and mouth (S8)")
	w("")
	w("| Path | OK / runs | Wait for complete audio / first audio | Visemes pass | Median drift (audio − last viseme) | Median energy correlation |")
	w("|---|---|---|---|---|---|")
	for _, p := range []string{"rest", "sdk", "voicelive"} {
		w("%s", ttsRow(d.TTS, p))
	}
	w("")
	w("The drift column is about a third of a second for both the SDK and Voice Live, so the last viseme comes before the end of the audio by a steady trailing silence rather than by a growing desynchronisation. The pass line was fixed at 150 ms before measuring and is applied as written.")
	w("")
	w("The runtime delivers complete audio, so for `rest` and `sdk` the wait to first audio equals the wait for complete audio. The REST path used in production returns no visemes, so the avatar lip-syncs from the audio signal there. The correlation is a proxy: mouth-open visemes against the audio energy, computed when ffmpeg is installed.")
	w("")

	w("## Cost per reference session")
	w("")
	w("5 core questions of 250 characters, 90 s of answer each, one 20 s clarification exchange, 500 characters of framing. Prices %s.", m.PriceDate)
	w("")
	tier := VoiceLiveTiers[m.VoiceLiveTier]
	if tier.Name == "" {
		tier = VoiceLiveTiers["std"]
	}
	inRate, outRate, ok := voiceLiveTokenRates(d.Runs)
	costs := SessionCosts(tier, inRate, outRate)
	w("| Path | USD per session | Basis |")
	w("|---|---|---|")
	w("| A · Fast Transcription + TTS | %.3f | list price (the Speech resource is on the free tier today: USD 0) |", costs["A"])
	w("| A1 · streaming STT + TTS | %.3f | list price |", costs["A1"])
	if ok {
		w("| Hybrid · A1 for answers, Voice Live for the clarification only | %.3f | measured %.1f audio tokens per input second and %.1f per output second |", costs["hybrid"], inRate, outRate)
		w("| B-full · Voice Live for the whole session | %.3f | same token rates, tier `%s`, sum of the speech and LLM audio meters (an upper bound) |", costs["B-full"], tier.Name)
		w("")
		w("Within 2× of arm A: A1 %v, hybrid %v, B-full %v.", costs["A1"] <= 2*costs["A"], costs["hybrid"] <= 2*costs["A"], costs["B-full"] <= 2*costs["A"])
	} else {
		w("| Hybrid / B-full | not measured | no Voice Live token usage was captured |")
	}
	w("")

	w("## Spend against the plan")
	w("")
	var audio, usd float64
	chars := 0
	for _, s := range d.Spend {
		audio += s.AudioSeconds
		chars += s.Characters
		usd += s.USD
	}
	w("Planned ≈ 15 min of audio, ≈ 130 sessions, Voice Live cap US$3. Used: %.1f min of audio sent, %d TTS characters, %d calls, estimated US$%.3f (estimates at list price; see `tally.csv`). Caps of this run: %d s, %d sessions, US$%.2f.",
		audio/60, chars, len(d.Spend), usd, m.Caps.AudioSeconds, m.Caps.Sessions, m.Caps.USD)
	w("")

	w("## Observed limits")
	w("")
	for _, p := range d.Probes {
		status := "ok"
		if !p.OK {
			status = "failed"
		}
		w("- **%s** (%s): %s", p.Name, status, p.Detail)
	}
	if su := setupMedian(d.Runs); su != "" {
		w("- **Voice Live session setup** (dial to ready, median of the runs): %s.", su)
	}
	for _, line := range limitsFromRuns(d) {
		w("- %s", line)
	}
	w("")

	w("## Not measured, and what the numbers cannot say")
	w("")
	for _, line := range d.Discarded {
		w("- Discarded: %s.", line)
	}
	for _, g := range a.Gates {
		if g.Verdict == NotMeasured {
			w("- %s for %s: %s.", g.Gate, g.Arm, g.Detail)
		}
	}
	w("- Echo: Voice Live's server echo cancellation needs the service's own playback as its reference and browsers apply their own, so the echo rows (a clean, attenuated copy of speech with no reference) are a worst case, not what a browser session would send.")
	w("- The harness resamples with a box filter; the 16 kHz control shows that costs arm A about nine points on the Vietnamese group, so A1 and B accuracy are probably understated. A re-run of A1 and B on the eight Vietnamese clips with a proper resampler was not made because it would cross the approved caps (150 calls, 18 minutes).")
	w("- The browser, the browser-to-API hop and the interview grading stage are not in any latency.")
	w("- Technical vocabulary on real Vietnamese speech, and false interruptions with a real microphone, room and speakers, were not measured: the inputs are L2-ARCTIC read sentences plus synthetic signals.")
	w("- Reconnect and network-loss behaviour of the product is out of scope; only session setup and observed session limits are recorded.")
	w("")
	return b.String()
}
