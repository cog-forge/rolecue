# KAN-417 · Voice benchmark evidence

Each measured run has a `YYYY-MM-DD-run-id/` folder here. Starting 418 or 419? Read [HANDOFF-KAN-418-419.md](HANDOFF-KAN-418-419.md) first. Each run folder's `report.md` has the full figures: gates, latency, accuracy, turn-taking,
mouth quality, cost per session and the recommended order for KAN-418 (streaming STT) and KAN-419 (Voice Live). `runs.csv` has one
row per attempt (`counted` says whether the row is the one used in the figures), `scenarios.csv` the turn-taking runs,
`visemes.csv` the speech runs, `tally.csv` the running spend and `manifest.csv` the inputs. [Spec](../../../spec/SPEC-KAN-417-voice-benchmark.md) ·
[Plan](../../../spec/PLAN-KAN-417-voice-benchmark.md)

| Run | Coverage | Evidence |
| --- | --- | --- |
| 2026-12-14, Speech `koreacentral`, Voice Live `japaneast` | 16 L2-ARCTIC short answers, 2 long answers, 3 technical scripts, 12 turn-taking clips, 6 spoken questions, 3 arms | [Report](2026-12-14-japaneast-01/report.md) |

Inputs are the 16 L2-ARCTIC clips of the [KAN-390 selection](../stt/l2-arctic-selection.csv) (CC BY-NC 4.0, attribution in the
[KAN-390 README](../stt/README.md)) plus synthetic clips made with Azure neural voices. No Candidate audio is used. Audio, provider
payloads and transcripts stay in a private capture outside the repository.

## Run

From `api/`, with the Speech SDK installed as in [azure-speech-sdk-spike.md](../../../api/docs/azure-speech-sdk-spike.md). The dry run
downloads the 28 pinned clips into a private cache, checks their checksums and prints the plan and the estimated spend; it calls no provider.

```sh
go run ./cmd/voice-benchmark                      # dry run: counts, seconds, estimated USD
```

After approval, load only the four Azure variables (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `AZURE_FOUNDRY_ENDPOINT`,
`AZURE_FOUNDRY_API_KEY`), build with `-tags azure_sdk` and run the phases in order. Every live phase needs the three caps and
stops before a call that would pass one.

```sh
go build -tags azure_sdk -o /path/outside/repo/vb ./cmd/voice-benchmark
vb -live -phase probe -run-id RUN -capture CAPTURE -max-audio-seconds 1080 -max-sessions 150 -max-usd 3
vb -live -phase 1  -vl-model gpt-4o-mini -run-id RUN -capture CAPTURE -max-audio-seconds 1080 -max-sessions 150 -max-usd 3
vb -live -phase 2  -vl-model gpt-4o-mini -run-id RUN -capture CAPTURE ...   # then 2b, 3 as in the report
vb -phase report -capture CAPTURE -out docs/benchmarks/voice/RUN              # rebuild the evidence, no provider call
```
