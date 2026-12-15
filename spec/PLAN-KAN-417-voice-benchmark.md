# PLAN · KAN-417 voice benchmark

Implements [SPEC-KAN-417-voice-benchmark](SPEC-KAN-417-voice-benchmark.md) (approved 14/12). Tasks are tracked as the
checkboxes below. Work test-first, commit after each task as `namdang-fdp` (no Claude trailer), do not push before the
last task. All paths are relative to the repo root; commands run from `api/` unless stated.

## Setup used by every task

```sh
export SPEECHSDK_ROOT="$HOME/.cache/speechsdk-1.53.0"           # already installed (KAN-248 recipe)
export CGO_ENABLED=1 CGO_CFLAGS="-I$SPEECHSDK_ROOT/include/c_api"
export CGO_LDFLAGS="-L$SPEECHSDK_ROOT/lib/x64 -lMicrosoft.CognitiveServices.Speech.core"
export LD_LIBRARY_PATH="$SPEECHSDK_ROOT/lib/x64${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
```

Keep these out of `.env`. Private captures and downloaded corpus clips live in `~/.cache/kan417-dev/voice/` (mode
`0700`), never in the repo. Live calls are sequential (the F0 Speech tier allows 1 concurrent real-time request).

## Architecture decisions

- One package `api/internal/pkg/voicebench/` of new files plus `api/cmd/voice-benchmark/main.go`. Existing files are not edited.
- **One new file outside it:** `api/internal/pkg/stt/benchmark/export.go`. `words`, `align` and `readWave` are unexported, so a
  five-line exported wrapper (`WER`, `Wave`) is added in a *new* file of that package instead of copying the scorer.
  If review prefers zero edits there, the wrapper moves into `voicebench` as a copy; tests keep both in agreement.
- Every provider sits behind a small interface (`Arm`) with a fake, so CI and unit tests never need keys.
- The Speech SDK arm (A1) and the SDK TTS (A, S8) sit behind the `azure_sdk` tag; without the tag the arm is a stub returning "not built".
- Marks are integer milliseconds on one monotonic clock; ratios exist only in `report.go`.

## Tasks

### Phase 1 · Offline foundation (no credentials, no spend)

- [x] **T1 · Scaffold, budget and dry-run.** `main.go` with modes `-dry-run` (default), `-probe`, `-live`, `-replay`; `budget.go`
  with caps (`-max-audio-seconds`, `-max-sessions`, `-max-usd`) and a tally that writes `tally.csv`.
  - Accept: `-live` without all three caps exits non-zero; a call that would pass a cap is refused before it is made; the tally
    is monotonic and reconciles with its CSV.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'Budget|Flags'` · `go vet ./cmd/voice-benchmark/...`
  - Files: `cmd/voice-benchmark/main.go`, `internal/pkg/voicebench/budget.go`, `budget_test.go`, `flags_test.go`. Scope: S.
- [x] **T2 · Corpus fetch, manifest, end-of-speech.** Download only the 16 selected clips (8 vi, 4 zh, 4 ko, original) from the pinned
  KAN-390 mirror into the private cache, verify SHA-256 against `docs/benchmarks/stt/2026-12-11-koreacentral-combined/manifest.csv`,
  append the 2 s silence tail, compute EoS per clip with the spec rule, add the `export.go` wrapper.
  - Accept: a wrong checksum aborts; EoS is identical on two runs; the manifest lists clip id, L1, EoS ms, checksum.
  - Verify: `go test ./internal/pkg/voicebench/... ./internal/pkg/stt/benchmark/... -run 'Manifest|EndOfSpeech|WER'`; `-dry-run` prints 16 clips and their seconds.
  - Files: `voicebench/manifest.go`, `eos.go`, `fetch.go`, `stt/benchmark/export.go` + tests. Scope: M. **Needs network for the download only.**
- [x] **T3 · Pure metrics: latency, interruption, viseme, cost.** `metrics.go` (marks, median/min/max, p95 only when n ≥ 20, false
  interruption, premature end-of-turn, tail loss), `viseme.go` (monotonic, last-offset drift, energy correlation), `cost.go`
  (reference session, dated price table with "unverified" support).
  - Accept: each function has hand-computed cases including empty, `-1` marks, ties and n = 1.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'Metrics|Viseme|Cost'`
  - Files: `metrics.go`, `viseme.go`, `cost.go` + 3 tests. Scope: M.
- [x] **T4 · Scenario clips (offline part).** Builders for S3 long concatenations, S7 pauses (1.5 s and 3.0 s), S6 echo at −12/−20 dB with 80 ms
  delay, noise burst and room noise, S5 overlap at a known offset.
  - Accept: output length and sample positions match the arguments exactly; seeds make noise reproducible.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'Scenario|Mix'`
  - Files: `scenario.go`, `mix.go` + tests. Scope: S.

### Checkpoint 1
- [x] `make -C api fmt-check vet test build` passes; `-dry-run` shows ≈ 15 min, ≈ 130 sessions and the estimated spend; nothing live yet.

### Phase 2 · Arm A, report, probe (Phase 0 of the spec)

- [x] **T5 · Arm A (Fast Transcription + TTS) with fakes.** `Arm` interface (`Run(ctx, clip) Marks, Result`), `arm_fast.go` wrapping `stt/azure` and the repo TTS
  (SDK path under the tag, REST otherwise), recording whether the SDK or REST path ran; fake arm for tests; 4 s request spacing and 429 = stop.
  - Accept: fake run yields marks that satisfy `EoS ≤ Final ≤ ReplyStart`; a 429 stops the arm and marks the rest unattempted.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'ArmFast'`
  - Files: `arm.go`, `arm_fast.go`, `fake.go` + tests. Scope: M.
- [x] **T6 · Capture, CSVs, report, replay.** `report.go`: private capture (JSON, `0600`), `runs.csv`, `scenarios.csv`, `visemes.csv`, `tally.csv`, `manifest.csv`,
  `report.md` with gates and the recommendation rule, `-replay` rebuilding byte-identical output.
  - Accept: every figure in `report.md` equals a CSV aggregate (test); replay of a fixture equals the stored output; "not measured" prints for missing arms; gates print counts with denominators.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'Report|Replay|Gates'`
  - Files: `capture.go`, `report.go`, `gates.go` + tests, `docs/benchmarks/voice/README.md`. Scope: M.
- [x] **T7 · Probe (live, almost free).** `-probe`: build the SDK arm with `azure_sdk`, measure SDK recognizer-ready time and RTT baselines to `koreacentral` and the Foundry
  endpoint, send a Voice Live WebSocket handshake with no audio (model, voice and `viseme_id` capability from `session.created`/errors), record a dated price table by hand
  from the official pages into `cost.go`, check whether streaming usage appears in the Fast Transcription counter the user watches in the portal.
  - Accept: probe output lists region, model, voice, viseme flag, session limits, RTTs and price date; no audio sent to Voice Live; spend recorded in the tally.
  - Verify: run `-probe`, read the output with the user. **Decision:** if Voice Live is unavailable, stop and ask before anything else (spec Open question 1).
  - Files: `probe.go`, `cost.go` (prices) + test with a fake WebSocket server. Scope: S.

### Checkpoint 2
- [x] Probe result shown to the user (Voice Live yes/no, prices, RTT, which TTS path runs). Continue only on their answer if anything is unavailable.

### Phase 3 · Arm A1 and the Phase 1 live run

- [x] **T8 · Arm A1 (streaming STT).** `arm_stream.go` (tag `azure_sdk`) with a push stream fed at 1× real time with pacing correction, first partial and final marks,
  partial-stability count; `arm_stream_stub.go` for the default build.
  - Accept: against a scripted fake recognizer, marks and stability counts match the script; default build compiles and the stub reports "not built".
  - Verify: `go test ./internal/pkg/voicebench/...` and `go test -tags azure_sdk ./internal/pkg/voicebench/...`
  - Files: `arm_stream.go`, `arm_stream_stub.go`, `pacer.go` + tests. Scope: M.
- [x] **T9 · Phase 1 live run.** S2 (+S1), S3, S4 on A and A1; S8 on A; clip synthesis for S4 and the "yeah" clip (≈ 1,100 characters). Sequential, 4 s spacing, tally after every call.
  - Accept: `runs.csv`, `visemes.csv`, `tally.csv` written under `docs/benchmarks/voice/2026-12-14-<run-id>/`; spend within the plan; WER on the Vietnamese group compared with arm A's KAN-390 figure.
  - Verify: `-dry-run` first and read the counts; then `-live -arms a,a1 ...` with the caps; `-replay` reproduces the CSVs.
  - Files: evidence folder only (+ private capture). Scope: run.

### Checkpoint 3
- [x] Phase 1 numbers summarized to the user (latency A vs A1, WER, SDK or REST TTS path). Continue to Voice Live unless the user stops it.

### Phase 4 · Voice Live and turn-taking

- [x] **T10 · Arm B (Voice Live).** `arm_voicelive.go` over `gorilla/websocket`: session setup (turn detection, `create_response` off for B-asr and on for B-full, `viseme_id` output),
  1× audio append, marks from `speech_stopped`, transcript completed and first `response.audio.delta`, viseme events with `audio_offset_ms`.
  - Accept: against a fake Voice Live server (late events, dropped socket, error frame) marks and visemes match the script; a dropped socket yields a timeout row, never a latency.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'VoiceLive'`
  - Files: `arm_voicelive.go`, `voicelive_protocol.go`, `fake_voicelive_test.go` + test. Scope: M.
- [x] **T11 · Turn-taking runner (S5–S7).** Runs the scenario clips on A1 and B, counts speech-started events and non-empty partials on distractors, premature finals on pauses, onset-to-event time for barge-in; audio of S5/S6 played "over" the avatar track as a mixed input.
  - Accept: scripted event lists produce the exact counts; silence clip never counts as speech when no event arrives.
  - Verify: `go test ./internal/pkg/voicebench/... -run 'TurnTaking'`
  - Files: `turntaking.go` + test. Scope: S.
- [x] **T12 · Viseme review page (default on, rating optional).** A standalone `docs/benchmarks/voice/viewer/index.html` (no build step) that plays an utterance and animates a simple mouth shape from `visemes.csv`/JSON; the harness writes the JSON next to the capture.
  - Accept: opens from disk with a local audio file and a viseme JSON; no network requests.
  - Verify: open it with a captured fixture in the browser and check the mouth follows the audio.
  - Files: `viewer/index.html`, `voicebench/visemejson.go` + test. Scope: S.
- [x] **T13 · Phase 2 live run.** S2, S3, S4 on B; S5–S7 on A1 and B; S8 on B-full. Voice Live cap US$3, sessions ≤ 150 in total.
  - Accept: all CSVs extended; tally within caps; the run stops and asks if a cap would be crossed.
  - Verify: `-dry-run` counts, `-live -arms a1,b ...`, `-replay` reproduces.
  - Files: evidence folder only. Scope: run.

### Checkpoint 4
- [x] Evidence complete; any arm or scenario that could not run is marked "not measured" with the reason.

### Phase 5 · Report and PR

- [x] **T14 · Final report.** `report.md` generated, then reviewed by hand: gates with counts and "indicative" caveat, latency tables with RTT notes (koreacentral vs japaneast),
  limits seen, cost per reference session (A, A1, hybrid, B-full) with price date, recommended order for 418/419 by the spec's rule, running spend tally, "not measured" list,
  what 418/419 would need to change (text only).
  - Accept: every number traces to a CSV row (test passes); synthetic-signal and small-sample limits stated; no secrets, audio or own-voice transcripts in the folder.
  - Verify: `go test ./internal/pkg/voicebench/...`; grep the folder for keys and endpoints with query strings.
  - Files: evidence folder, `docs/benchmarks/voice/README.md`. Scope: S.
- [ ] **T15 · Gate, rebase and PR.** `make -C api fmt-check vet test build`, `go build -tags azure_sdk ./cmd/voice-benchmark`, rebase on `origin/main`, push with the credential-helper override, open the PR to `main` linking the spec, plan and report; comment the result on KAN-417.
  - Accept: CI green; PR body has the summary, spend tally and the recommendation. No Claude footer.
  - Verify: `gh pr checks`. **Ask the user before pushing.** Scope: S.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| F0 allows 1 concurrent real-time request, 429 seen in KAN-390 | Med | Strictly sequential runs, 4 s spacing, 429 stops the arm |
| Voice Live not available for the Foundry resource (Japan East) or model/voice differs | High | T7 probes before any spend; if unavailable stop and ask, B reported "not measured" |
| Different regions (`koreacentral` vs `japaneast`) bias latency | Med | RTT baseline per endpoint in the report, G1 read with the note |
| 15 minutes gives tiny samples | Med | Gates labelled indicative, counts with denominators, no p95 under n = 20 |
| Real-time pacing drift distorts marks | Med | Pacer corrects against a monotonic clock; unit test on drift |
| cgo SDK build breaks on this machine | Low | Already built here for KAN-248; stub keeps the default build green |
| Synthetic distractors cleaner than real ones | Med | Stated in the report; optional real-signal check after Phase 1 if the user records |
| Voice Live price unverifiable | Low | Printed as "unverified", cap US$3 still enforced by tally |

## Open questions

- None blocking. Voice Live availability (T7) and the optional own-voice check are the only decision points.

## Run log (14/12)

- T1 to T14 done. T15: gate (`make -C api fmt-check vet test build`, `golangci-lint`, the `azure_sdk` build) passes; **push and PR wait for the user**.
- Evidence: `docs/benchmarks/voice/2026-12-14-japaneast-01/`. Spend: 17.5 min of audio, 145 calls, about US$1.2 at list price (caps 18 min, 150 calls, US$3).
- Added after the first results, all inside the approved caps: phase `1b` (the two long answers on A after HTTP 429), phase `2b` (Voice Live S2 to S4 repeated after a harness bug that stopped reading at the first `response.done`; the first attempt is discarded in the capture and its cost is kept), phase `3` (A at 16 kHz as a resampling control; Voice Live with the filler filter on and 1.8 s of silence).
- Not done, because it would cross the caps: A1 and B on the Vietnamese clips with a proper resampler.
