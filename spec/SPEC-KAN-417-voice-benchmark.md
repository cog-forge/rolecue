# KAN-417 · Voice benchmark: Azure today vs streaming STT vs Voice Live

**Status:** draft 2026-12-13, for review. [Jira KAN-417](https://sp26-sep490.atlassian.net/browse/KAN-417).
Executes the measurement part of [SPEC-interview-live-audio-provider-spike](SPEC-interview-live-audio-provider-spike.md)
(read it first; this document does not repeat its comparison table) for the audio goals of
[SPEC-KAN-388](SPEC-KAN-388-interview-realism.md). It is the gate for KAN-418 (streaming STT) and KAN-419
(Voice Live): neither starts until the report from this lane is merged.

## Why this task exists

The interview room works today as: record the whole answer, upload it, one Fast Transcription call, grade, pick
the next question, synthesize the whole next question with Azure TTS, send it as one atomic `interviewer.turn`.
Three things are unknown, and 418/419 would spend weeks on guesses about them:

1. **How much time a Candidate waits** between the end of their answer and the next question, and how much of
   it streaming STT or Voice Live would remove.
2. **Whether voice-driven interruption is safe.** A server that stops the avatar when it hears speech must not
   stop for a cough, "yeah", the avatar's own echo or a thinking pause. A false interruption in an interview is
   worse than a slow turn.
3. **Whether the avatar's mouth stays right** (viseme timeline in sync with the audio that is really played) and
   **what a session costs** on each path, for English spoken by non-native speakers, Vietnamese first.

The deliverable is **a report with measured numbers, observed limits and a recommended order for 418/419**. It
is not a product feature: no UI, no runtime change, no migration, no protocol change.

## Intent

Measure three Azure paths on the same inputs, with a throwaway harness that never touches the interview
runtime:

| Arm | What runs | Role |
|---|---|---|
| **A** · Azure today | Whole recording → Fast Transcription `2024-11-15` (the existing `stt/azure` adapter) → Azure TTS, full audio before delivery (the existing `tts` adapter) | Baseline |
| **A1** · Streaming STT | Azure Speech SDK continuous recognition on a push stream, partials and finals, then the same TTS as A | Tests "streaming STT, keep everything else" (KAN-418) |
| **B** · Voice Live | Voice Live WebSocket, server turn detection, `create_response` off for the STT/VAD role (**B-asr**) and on for a short spoken reply (**B-full**), viseme output on | Tests the two-way path (KAN-419) |

Gemini Live is a documentation reference only and is not measured (decided in the spike spec).

## Decisions settled here

| Choice | Decision | Reason |
|---|---|---|
| Where the harness lives | `api/cmd/voice-benchmark/` and new files under `api/internal/pkg/voicebench/` | Go `internal` rules let only code inside `api/` reuse the STT adapter, TTS adapter, WER scorer and corpus loader (the KAN-390 pattern). Only new files are added; no existing file is edited. |
| New dependencies | None | `gorilla/websocket` and the Speech SDK are already in `go.mod`. If a task needs another module, stop and ask. |
| Speech SDK arm | Build tag `azure_sdk`, as the TTS SDK adapter does | Streaming recognition needs the cgo SDK. Task 0 checks the native libraries on this machine. If they cannot be installed, A1 falls back to the documented real-time WebSocket protocol and the report says so. |
| Inputs | L2-ARCTIC clips (the 96-clip KAN-390 selection) for accent and WER; synthetic scenario clips for turn-taking; synthetic technical scripts; optional recordings of the user's own voice | No Candidate audio is ever used. |
| How live speech is simulated | The harness streams each clip at **1× real time** into A1 and B, with 2 s of low-level silence appended to every clip for all arms | Providers endpoint on silence; the same tail for every arm keeps the comparison fair. |
| End of speech (EoS) | Computed offline per clip by a fixed energy rule (20 ms frames, threshold set per clip at −35 dB below its own peak RMS, last frame above it) and written to the manifest | One definition for all arms; the number is reproducible. |
| Where it is measured | The harness calls Azure from this machine, server-side. The browser hop and the browser→API leg are not in the numbers. The report states the round trip to each endpoint (a TLS-handshake baseline taken in the same session) next to every latency | A and A1/B must be compared on the same network; the absolute figures are not production figures. |
| Decide the verdict rules before the numbers | The gates below are fixed in this spec and applied mechanically in the report | Same practice as KAN-390 (`0.70` chosen before measuring). |
| What "next question" latency covers | Provider time only: EoS → transcript final → (a constant stand-in for grading and question choice, reported separately and identical for all arms) → first audible audio. Arms A and A1 include full TTS synthesis, because the runtime delivers complete audio. B-full counts the first `response.audio.delta` | The grading and selection stage (KAN-394) is the same for every path and is measured elsewhere. |

## Phases

| Phase | Content | Cost | Decision point |
|---|---|---|---|
| **0 · Probe** | Confirm the resource behind `AZURE_SPEECH_KEY`, whether streaming counts against the Fast Transcription quota, Voice Live availability (region, model, voice, `viseme_id`) on `rolecue-ai-foundry`, and dated prices. A few seconds of audio | about US$0 | If Voice Live is unavailable, Phase 2 shrinks to A1 only and B is "not measured" (Open question 1) |
| **1 · A vs A1** | S2, S3, S4 and S1 on A and A1; S8 on A | US$0 (F0) | Report numbers before spending on Voice Live |
| **2 · Voice Live and turn-taking** | S2, S3, S4 on B; S5–S7 on A1 and B; S8 on B-full | Voice Live only, under US$2 | Final report and recommendation |

Phase 1 and 2 share the same harness and the same capture, so Phase 2 is a continuation, not a new tool.

## Behaviour: what each scenario measures

Every row runs on every arm that can meaningfully take part. "n/a" is reported as not applicable, never as zero.

| # | Scenario | Clips | A | A1 | B | Metrics (all in ms unless noted) |
|---|---|---|---|---|---|---|
| S1 | **Accuracy and accent.** No separate run: WER comes from the S2 clips (L2-ARCTIC, original condition only). Arm A uses its KAN-390 result for the same clip ids; the noise condition is not re-measured | (S2) | reuse KAN-390 | from S2 | from S2 | WER (same normalization and scorer as KAN-390), S/D/I/N, by L1 group and condition |
| S2 | **Latency, short answers.** 16 clips (8 vi, 4 zh, 4 ko, original), 1 run each | 16 | run | run | run | first partial (from speech start), final transcript (from EoS), first audible reply (from EoS); median with min–max per arm and per L1 group. p95 only when n ≥ 20, otherwise not claimed |
| S3 | **Latency, long answers.** 2 concatenations of 6 clips of one Vietnamese speaker with natural 0.4–1.2 s gaps, about 30 s each | 2 | run | run | run | same as S2, plus partial-stability (how often an earlier partial word changes) for A1 and B |
| S4 | **Technical vocabulary.** 3 scripts (idempotency, Kubernetes/PostgreSQL, queue retry with "exactly-once") read by one Azure neural `en-IN` voice; plus the user's own recordings if provided (Open question 2) | 3 (+3) | run | run | run | WER and marked-term errors. Synthetic voices are labelled as such: they test vocabulary and accent proxies, not real Vietnamese speech |
| S5 | **Barge-in (true).** The avatar's audio plays while the clip starts at a known offset | 3 | manual stop only | run | run | from speech onset to the provider's speech-started event; the playback cut itself is a known client constant and is added in the report, not measured |
| S6 | **Distractors (must not interrupt).** Synthetic "yeah"; a short noise burst (a proxy, labelled so, not a real cough); the avatar's own audio looped back at −12 dB and −20 dB with 80 ms delay (echo proxy); room-level noise; silence (6 clips: "yeah", noise burst, echo −12 dB, echo −20 dB, room noise, silence) | 6 | n/a | run | run | false-interruption count (speech-started or non-empty partial on a distractor), counts with denominators, no percentages |
| S7 | **Thinking pause.** A real clip, a 1.5 s pause, then the rest; same with 3.0 s (3 runs: two at 1.5 s, one at 3.0 s) | 3 | n/a | run | run | premature end-of-turn count (final emitted before the clip's real EoS), tail words lost (WER against the full reference) |
| S8 | **Voice and mouth.** 6 interviewer questions of about 250 characters. A: the TTS path the runtime uses. B-full: Voice Live voice with `viseme_id` output | 6 | run | n/a | run | viseme coverage, offset monotonicity, last offset vs audio duration, correlation between mouth-open visemes and the audio energy envelope; which TTS path (SDK with visemes or REST without) the build really runs |
| S9 | **Setup and limits.** Connection setup time (SDK recognizer ready, Voice Live `session.created`), maximum session length, concurrency and rate-limit behaviour seen, accepted codecs and sample rates, region and model availability | n/a | run | run | run | observed values and the error text class (no secrets) |

Counts that are not repeatable from the manifest do not enter the report. The user can additionally run an
optional real-microphone pass with the harness `-mic` mode (a few takes: echo through speakers, a real cough,
"yeah", a mid-answer pause); it is reported separately and marked "not measured" if skipped.

## Gates (fixed before measuring)

With about 15 minutes of audio the samples are small. Every gate result is **indicative**, shown as counts with
denominators, and the report says which verdict would change with one more failure.

The report applies these to the measured numbers and prints pass, fail or "not measured" for each, with the
numerator and denominator.

| Gate | Rule | Applies to |
|---|---|---|
| G1 Latency | Median EoS → first audible reply is at least 30% lower than arm A on S2 | A1, B |
| G2 No false interruption | At most 1 false interruption in the 6 distractor clips (S6), and none on silence | A1, B |
| G3 Pauses | No premature end-of-turn in the two 1.5 s pause runs (S7); the 3.0 s pause is reported, not gated | A1, B |
| G4 Accuracy | WER on the Vietnamese group (S1) is not more than 3 percentage points above arm A's KAN-390 figure (26.79%) | A1, B |
| G5 Mouth | Every utterance has visemes; offsets are monotonic; the last offset is within ±150 ms of the audio duration; energy correlation reported with the ±150 ms rule as the pass line | A (SDK path), B-full |
| G6 Cost | Cost of the reference session (below) is reported for every arm; no pass line, the report says whether it is within 2× of arm A | all |

**Recommendation rule.** 418 (streaming STT) goes first unless B passes G1 to G5 and A1 fails G1 or G2 or G3. If B
fails G2 or G3, 419 is recommended only for the clarification segment (barge-in disabled, manual stop kept) or
deferred. If A1 and B both fail G1, neither is recommended and the report says what to change first. If a path
could not be measured, the report says "not measured" and does not rank it.

## Cost model

- **Reference session:** 5 core questions (250 characters of speech each, about 15 s), 90 s of answer per
  question (7.5 min), one 20 s clarification exchange, greeting and closing line (about 500 characters).
- Arms are costed from the **usage the harness measured** (audio seconds, characters, Voice Live
  input/output audio and tokens when the service reports them) times the public unit price **fetched and dated in
  Task 0**; repo price tables (`tts.PriceModel` and the usage meters) are used where they hold the meter. A price
  that cannot be verified is printed as "unverified", not guessed.
- Reported per arm: A; A1; **hybrid** (A1 for answers, Voice Live only for the clarification exchange, the spike's
  chosen design); **B-full** (Voice Live for the whole session). TTS cache hits are shown separately (cache
  assumed cold, so the number is the worst case).

## Planned spend (needs approval with this spec)

Real STT/TTS/Voice Live runs are approved for this lane only (user, 13/12). The user set the budget at **about 15
minutes of input audio in total** (14/12). The harness enforces it: `-live` requires `-max-audio-seconds`,
`-max-sessions` and `-max-usd`; it stops before a call that would exceed one of them and the running tally is
written to `tally.csv` and the report.

| Item | Audio in or text | Sessions |
|---|---|---|
| S2 (+S1) on A, A1, B: 16 clips, about 1.0 min per arm | 3.0 min | 48 |
| S3 on A, A1, B: 2 long answers, about 1.0 min per arm | 3.0 min | 6 |
| S4 on A, A1, B: 3 clips, about 1.0 min per arm; TTS to make them about 1,100 characters | 3.0 min | 9 |
| S5–S7 on A1 and B: 12 scenario clips of about 8 s | 3.2 min | 24 |
| S8: 6 questions through TTS (SDK and REST) and the B-full voice | about 3,000 characters; about 1.5 min of Voice Live audio out | about 12 |
| Retries, smoke checks, Task 0 probes (reserve) | 2.8 min | about 30 |
| **Planned total** | **≈ 15 min of input audio, ≈ 5,000 TTS characters, ≈ 1.5 min Voice Live audio out** | **≈ 130** |

**Cost.** The Speech resource used by the repo is on the free tier (F0). On 14/12 the portal showed 4 h 04 min of
Fast Transcription and 442,048 TTS characters left in December. This lane uses about 600 s of STT and 5,000
characters, so **arms A and A1 cost US$0** and F0 rejects requests at the limit instead of billing. Voice Live is
billed per token on the Foundry resource (tier set by the model, not by us) and is the only item that can cost
money: rough estimate **under US$2** from remembered prices, **hard cap US$3** (`-max-usd`), replaced by a dated
price in Task 0. The reference-session cost model below still prices arms A and A1 at the public S0 list price, since
that is what production would pay.

Hard caps for the run: **18 min** of input audio, **150 sessions**, US$3. Exceeding any of them means stopping
and asking.

**F0 limits that shape the run.** Real-time speech to text allows **1 concurrent request** on F0 and the 5 free
hours a month are shared with custom models, so the harness runs arms A and A1 strictly one session at a time.

The harness paces requests (default 4 s spacing for Fast Transcription, the interval that avoided HTTP 429 in
KAN-390) and treats 429 as a stop for that arm, not as data.

## What is stored

**Nothing in the database. No migration. No protocol change.**

In the repository, one folder per approved run, `docs/benchmarks/voice/<YYYY-MM-DD>-<run-id>/`:

| File | Content |
|---|---|
| `report.md` | Summary, gates, per-arm tables (median, p95, n), limits, cost, recommended order for 418/419, the running spend tally |
| `runs.csv` | One row per (clip, arm, repeat): the integer millisecond marks (stream start, EoS, first partial, final, reply start), status, error class |
| `scenarios.csv` | One row per turn-taking run: scenario, arm, event counts, pass flag |
| `visemes.csv` | One row per utterance: count, monotonic flag, last offset, audio duration, correlation |
| `tally.csv` | Cumulative audio seconds, characters, sessions, estimated USD after every call |
| `manifest.csv` | Clip ids, source, EoS ms, checksum, noise seed; for synthetic clips the voice and script id |

Raw provider payloads, audio, transcripts of the user's own voice and keys stay outside the repository (private
capture, mode `0600`, absolute path given with `-capture`). Counts are integers; ratios are computed when the report
is built (KAN-390 rule). Every number in `report.md` traces to a row in a CSV.

## Edge cases

| Case | Result |
|---|---|
| Voice Live is not available for the resource, region, model or voice | Arm B (or B-full) is reported "not measured" with the exact reason; the lane does not create resources or spend elsewhere without asking (Open question 1) |
| HTTP 429 or quota error mid-run | That arm stops; finished runs are kept; the report marks the rest unattempted (the KAN-390 behaviour) |
| A provider returns no partials | First-partial is "none"; the final is still measured |
| A final arrives after the appended silence ended | Recorded as is; if no final arrives within 15 s the run is a timeout, not a latency |
| Echo clip is transcribed as speech by the provider | A false interruption, counted; the transcript is kept out of the repo |
| Two arms disagree on a clip's EoS | Not possible: EoS comes from the manifest, never from a provider |
| Run interrupted | `-replay` rebuilds all CSVs and the report from the private capture without provider calls |
| The tally would exceed a cap | The next call is not made; the harness exits non-zero and prints the tally |
| Clock offsets | All marks use one monotonic clock in the harness; provider-side timestamps are stored beside them, never mixed |

## Commands

```sh
# from api/ (no credentials needed)
go vet ./internal/pkg/voicebench/... ./cmd/voice-benchmark/...
go test ./internal/pkg/voicebench/...
go build -tags azure_sdk ./cmd/voice-benchmark          # A1 needs the cgo Speech SDK
go run ./cmd/voice-benchmark -corpus "$L2_ARCTIC_ROOT" \
  -manifest ../docs/benchmarks/stt/l2-arctic-selection.csv -dry-run   # counts, audio seconds, estimated spend

# after approval, with AZURE_SPEECH_KEY / AZURE_SPEECH_REGION / the Foundry endpoint loaded
go run -tags azure_sdk ./cmd/voice-benchmark -live -arms a,a1,b \
  -max-audio-seconds 1080 -max-sessions 150 -max-usd 3 \
  -capture "$VOICE_CAPTURE_PATH" -out "../docs/benchmarks/voice/$VOICE_RUN_ID"
go run ./cmd/voice-benchmark -replay -capture "$VOICE_CAPTURE_PATH" -out "../docs/benchmarks/voice/$VOICE_RUN_ID-r"
make -C api fmt-check vet test build                      # the project gate, run before the PR
```

## Project structure

```
api/cmd/voice-benchmark/main.go            flags, modes (-dry-run default, -live, -replay, -mic)
api/internal/pkg/voicebench/               NEW files only
  manifest.go   clips, EoS rule, synthetic scenario builder (echo, noise burst, pauses)
  budget.go     caps and running tally
  arm_fast.go   arm A (stt/azure adapter, tts adapter)
  arm_stream.go arm A1 (build tag azure_sdk; stub otherwise)
  arm_voicelive.go  arm B (gorilla/websocket)
  metrics.go    latency marks, false interruption, premature EoS, percentiles
  viseme.go     monotonic, drift, energy correlation
  cost.go       reference session and dated price table
  report.go     CSV and report.md, gates, recommendation rule
docs/benchmarks/voice/                     README.md and one folder per approved run
spec/SPEC-KAN-417-voice-benchmark.md       this file
spec/PLAN-KAN-417-voice-benchmark.md       after approval
```

No file in `api/internal/features/interview/**`, `frontend/**`, `docs/interview-ws-protocol.md` or the shared
hotspots listed in the lane prompt is edited, so this lane cannot conflict with KAN-414/415/416. The report's
protocol and runtime proposals for 418/419 are text in the report only.

## Code style

Follow the repo (Go, `gofmt`, small packages, errors wrapped with `%w`, no panics). Marks are integer
milliseconds on one clock; ratios exist only at report time.

```go
// Marks holds one run's timestamps in milliseconds since the harness started the clip stream.
// -1 means the event never happened (never zero, which is a legal time).
type Marks struct {
	StreamStart, EndOfSpeech          int64
	FirstPartial, Final, ReplyStart   int64
}

func (m Marks) FinalAfterEOS() (int64, bool) {
	if m.Final < 0 || m.EndOfSpeech < 0 {
		return 0, false
	}
	return m.Final - m.EndOfSpeech, true
}
```

## Test plan

- **Unit (no credentials):** EoS rule on fixed samples; percentile and median with ties and small n; false
  interruption, premature EoS and tail-loss counters on scripted event lists; viseme checks (non-monotonic,
  drift, empty); budget caps stop before the call that would exceed them; cost model against hand-computed
  sessions; report totals equal the sum of CSV rows (KAN-390 reconciliation); `-replay` of a recorded fixture
  reproduces the same CSVs byte for byte.
- **Fake providers:** arms A, A1 and B run end to end against in-process fakes (a fake Voice Live WebSocket
  server, a scripted recognizer, a scripted TTS), including late events, 429 and a dropped socket, so CI never
  needs keys.
- **Live (approved, this lane only):** `-dry-run` first; Task 0 capability probe (a few seconds of audio per arm)
  before the big runs; then the planned runs. No `ai_live`/`stt`/`tts` test tag is added to the repo test suite.
- **Acceptance:** the report exists with every scenario that could run, every gate shows pass, fail or
  "not measured", every figure traces to a CSV row, the tally shows spend within the plan, and
  `make -C api fmt-check vet test build` passes.

## Boundaries

- **Always:** run the dry run and show the counts before live calls; stop at the caps; pin region, API versions,
  model, voice, VAD settings and the Git SHA in the report; label synthetic clips as synthetic; keep the tally
  current; keep `en-US` as the recognition locale.
- **Ask first:** spending beyond the plan or the US$3 Voice Live cap; creating or changing any Azure resource; adding a Go
  dependency; editing a shared hotspot file; starting any 418/419 work; running the optional mic pass.
- **Never:** use Candidate audio or transcripts; commit audio, payloads, transcripts of own-voice recordings or
  keys; present an unmeasured or estimated value as measured; touch the runtime, the migrations or another lane's
  files; `git stash pop`; add Claude attribution to commits or the PR; claim a path "supports" something the
  harness did not observe.

## Out of scope

Any change to the interview runtime, protocol, UI or schema; implementing 418/419; Gemini Live measurements;
reconnect and network-loss behaviour of the product (only the providers' setup time and session limits are
recorded); the grading and question-choice stage latency (KAN-394 measures it, a constant stand-in is used);
recruitment-specific rules; webcam and screen share; Vietnamese-language interviews (English only).

## Open questions

1. **Voice Live availability.** Voice Live runs on the Foundry resource `rolecue-ai-foundry` and needs it to sit in a
   supported region. Its region is not visible from the endpoint or the `.env`: please read it from the Azure portal,
   or let Task 0 probe it with a handshake that sends no audio. If the region is unsupported, do you approve creating
   a Foundry resource in a supported region, or should B be reported "not measured"?
2. ~~**Your own voice.**~~ Decided 14/12: **no recording of the user's voice for now.** Technical vocabulary is measured
   with synthetic `en-IN` speech only and turn-taking with synthetic signals; the report states both limits. The user
   may record about 1 minute after Phase 1 if Voice Live looks worth a real-signal check on false interruptions.
3. ~~**L2-ARCTIC location.**~~ Decided 14/12: the corpus is not on this machine. The harness downloads only the 16 selected clips
   from the pinned mirror of KAN-390 into a directory outside the repository and checks them against the manifest
   checksums (approved by the user).
4. **Gates and plan.** Are G1–G6 (indicative at this sample size) and the plan (≈15 min audio, ≈130 sessions, Voice Live
   cap US$3) acceptable as written?
5. **Viseme judgement.** Is the objective proxy (G5) enough, or do you also want a human check on a few clips via
   a small standalone HTML page (mouth shape synced to the audio, outside the real avatar)? Default: proxy plus
   that page, rating optional.
