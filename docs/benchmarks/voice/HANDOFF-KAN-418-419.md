# Handoff for KAN-418 and KAN-419

Read this first, then `2026-12-14-japaneast-01/report.md`. Everything here comes from that run (about 15 minutes of audio, so every
verdict is indicative). Code that produced it: `api/internal/pkg/voicebench` and `api/cmd/voice-benchmark`. Spec and plan:
`spec/SPEC-KAN-417-voice-benchmark.md`, `spec/PLAN-KAN-417-voice-benchmark.md`.

## Recommended order

**KAN-418 (streaming STT) first, then KAN-419 (Voice Live), and 419 only for the clarification segment** until its turn-taking is tuned.

| | Streaming STT (A1) | Voice Live (B) |
|---|---|---|
| Wait after the end of speech, 28 s answers (n=2) | 0.58 s, flat with answer length | 0.60 s |
| Same wait for Fast Transcription today | 2.3 s, grows with the recording | |
| Short answers, 2 to 5 s (n=16) | 0.46 s vs 0.56 s: no real gain | 0.65 s |
| Start of speech reported after | 1278 ms median | 254 ms median |
| Word error rate, Vietnamese group, same 16 kHz input as A (56 words) | +7 points worse than Fast Transcription | 3.6 points better |
| Turns closed before the speaker finished (S2 to S4) | 7 of 21 (phrase boundaries) | 7 of 21 (real turn ends) |
| Distractors that triggered it (6) | 3: "yeah" and two echo clips | 3, same ones |
| Cost of the reference session (list price) | 0.151 USD | 0.183 USD (all Voice Live) |

The gain of streaming is on **long answers**. Real answers last 30 to 180 s, so Fast Transcription's wait grows into seconds while a stream stays
near half a second. The pre-registered gate used short clips and could not show it; the long-answer evidence is two clips, so confirm it early in 418.

## KAN-418 notes

- Azure Speech SDK continuous recognition on a push stream of 16 kHz mono 16-bit PCM, locale `en-US`. Arm code: `arm_stream_sdk.go` (build tag
  `azure_sdk`). The recording ends with `CloseStream` when the Candidate stops, like today's upload; the final transcript then arrives about 0.46 s later.
- **Production needs a build change.** The API image builds with `CGO_ENABLED=0` and no `azure_sdk` tag, and the SDK is cgo with native libraries. The
  recipe is in `api/docs/azure-speech-sdk-spike.md` (KAN-248). Alternatively use the documented real-time WebSocket protocol and avoid cgo; not measured.
- **Quality.** Partial transcripts rewrite earlier words (88 changes over 21 runs): show them as a draft only. At equal input the streaming final text was about
  7 points worse than Fast Transcription on the Vietnamese group. Decide whether the stored draft is the streaming final or a Fast Transcription of the
  whole recording (the second adds back a wait that grows with length), and measure it with a proper resampler: the harness resamples 44.1 kHz to
  16 kHz with a box filter, which alone cost Fast Transcription about 9 points, so the streaming figures are probably pessimistic.
- **Free tier.** The Speech resource is F0: one concurrent real-time request and 5 free hours a month. Several Candidates at once need S0.
  Fast Transcription answered HTTP 429 after a burst of short requests; spacing of 20 s worked.
- Phrase boundaries: with default segmentation the SDK emits a final at pauses of about half a second. They are not turn ends (the Candidate ends the turn).
  `SegmentationSilenceTimeoutMs` is the lever; it was not tuned.
- Price: real-time speech to text 1.00 USD per hour, Fast Transcription 0.36 USD per hour (Azure Retail Prices API, 14/12/2026).

## KAN-419 notes

- Endpoint `wss://<foundry host>/voice-live/realtime?api-version=2026-04-10&model=gpt-4o-mini`, header `api-key`. The Foundry resource is in **Japan East**; the
  Speech resource is in Korea Central, so the arms differ by a different network path. Model `gpt-4o-mini` is Voice Live Standard tier. Session setup is about
  0.3 s, the first cold session took about 2 s. Code: `arm_voicelive.go` (`sessionUpdate` shows the exact session configuration).
- Session configuration that worked: `input_audio_sampling_rate` 16000, `input_audio_transcription` model `azure-speech` language `en`, `turn_detection`
  `azure_semantic_vad` with `silence_duration_ms` 500, `create_response` off when Voice Live is only the listener, `animation.outputs ["viseme_id"]`,
  voice `en-US-AvaNeural` type `azure-standard`.
- **Pitfall that cost a run:** a reply can start and finish before the Candidate has finished (the service closes the turn at a pause). Do not treat the first
  `response.done` as the end of the answer; keep reading until the audio ends.
- **Turn-taking is the open risk.** Defaults closed the turn at a pause in 7 of 21 answers and on 2 of 2 pauses of 1.5 s. With the filler-word filter on and 1.8 s of
  silence, one of those two stopped closing early, "yeah" still triggered it, and the wait grew from 0.6 s to 1.9 s (median of three pause runs). The echo clips triggered it too: they carry no echo
  cancellation reference. Voice Live's `server_echo_cancellation` uses the service's own playback as reference and browsers apply their own; neither was
  tested in a real session. Test with a real microphone before enabling barge-in.
- Visemes work: 154 to 219 `response.animation_viseme.delta` events per utterance, offsets increasing. The last viseme comes about 0.31 s before the end of the
  audio at every utterance, a constant trailing silence. That misses the 150 ms line fixed in the spec, so decide the line with the avatar in the loop. The
  SDK path behaves the same (0.34 s). The production API image uses the REST TTS path, which returns **no visemes**: the avatar lip-syncs from audio today.
- Cost: measured about 7.9 audio tokens per input second and 19.8 per output second (tier Standard, summed speech and LLM meters, an upper bound).

## What was not measured

A real microphone, room and speakers; Vietnamese speech with technical vocabulary (only synthetic `en-IN` for that); a real browser path; reconnect
behaviour; streaming and Voice Live with a proper resampler; the S5 barge-in over echo (inconclusive). The grading and question-choice stage is not in any
latency here.

## Re-running or extending

The harness reads four environment variables only (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `AZURE_FOUNDRY_ENDPOINT`, `AZURE_FOUNDRY_API_KEY`). The dry run
(`go run ./cmd/voice-benchmark` from `api/`) downloads 28 pinned clips into a private cache and prints counts and the estimated spend without any provider call.
Live phases need the three caps. The run used 17.5 of the approved 18 minutes and 145 of 150 calls: **a new live run needs a new approval from the user.**
The raw capture (with transcripts) lives outside the repository on the machine that ran it; `-phase report` rebuilds the evidence from it.
