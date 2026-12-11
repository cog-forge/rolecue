# KAN-390 · Azure speech recognition benchmark

Each measured run has its own `YYYY-MM-DD-run-id/` folder here. Open its `report.md` for WER by group and the comparison of `0.60`, `0.70` and `0.80`. `clips.csv` contains individual results and `manifest.csv` identifies the exact inputs. Run folders are reserved for actual measured evidence. [Benchmark spec](../../../spec/SPEC-stt-benchmark.md)

| Measurement | Coverage | Evidence |
| --- | --- | --- |
| **Combined benchmark** | **96 of 96 clips scored**, across eight speakers and three first-language groups. | [Report for the defense](2026-12-11-koreacentral-combined/report.md) · [Clip results](2026-12-11-koreacentral-combined/clips.csv) · [Input manifest](2026-12-11-koreacentral-combined/manifest.csv) · [Meaning review](2026-12-11-koreacentral-combined/meaning-review.csv) |
| 2026-12-11, Korea Central | 20 of 96 clips scored, all from two Vietnamese speakers. The other 76 attempts returned HTTP 429. | [Report](2026-12-11-koreacentral-01/report.md) · [Clip results](2026-12-11-koreacentral-01/clips.csv) · [Input manifest](2026-12-11-koreacentral-01/manifest.csv) · [Meaning review](2026-12-11-koreacentral-01/meaning-review.csv) |
| 2026-12-11, Korea Central follow-up | All 76 previously rate-limited clips scored. The 20 successful clips from the first pass were reused in the combined report. | [Report](2026-12-11-koreacentral-02/report.md) · [Clip results](2026-12-11-koreacentral-02/clips.csv) · [Input manifest](2026-12-11-koreacentral-02/manifest.csv) |

## Corpus

Use the published [L2-ARCTIC v5.0 corpus](https://psi.engr.tamu.edu/l2-arctic-corpus/), licensed CC BY-NC 4.0. The selection lists 48 source recordings, six common prompts from four speakers with Vietnamese as their first language, two speakers with Mandarin, and two with Korean. The runner makes one seeded pink-noise copy per source at `+10 dB SNR`. The corpus source, clip identifiers and content hashes are recorded in the evidence. Follow the corpus attribution instructions when reusing its material. [Corpus layout](https://psi.engr.tamu.edu/l2-arctic-corpus-docs/)

Before measuring, check the corpus transcripts against the selected audio. The manifest supports one uniquely matched replacement and reason per source clip. Its marked terms include general engineering vocabulary present in the corpus. Treat the coverage of technical interview language as limited and record that scope when presenting the results.

## Run

From `api/`, set `L2_ARCTIC_ROOT` to the extracted directory that contains the speaker folders. The dry run checks the source files, stages both conditions locally and prints the exact count and input seconds. It needs no credentials.

```sh
go run ./cmd/stt-benchmark -corpus "$L2_ARCTIC_ROOT" \
  -manifest ../docs/benchmarks/stt/l2-arctic-selection.csv -dry-run
```

After quota approval, load `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` for the approved resource. Set `STT_MAX_REQUESTS`, `STT_MAX_AUDIO_SECONDS`, and `STT_RUN_ID` to the approved limits and a unique dated run ID. Use an absolute `STT_CAPTURE_PATH` outside the repository for the private intermediate, which includes the corpus hypotheses and has mode `0600`.

```sh
go run ./cmd/stt-benchmark -corpus "$L2_ARCTIC_ROOT" \
  -manifest ../docs/benchmarks/stt/l2-arctic-selection.csv -live \
  -max-requests "$STT_MAX_REQUESTS" -max-audio-seconds "$STT_MAX_AUDIO_SECONDS" \
  -capture "$STT_CAPTURE_PATH" -out "../docs/benchmarks/stt/$STT_RUN_ID"
```

The runner starts requests at least four seconds apart by default. Set `-min-request-interval` to increase the spacing. It keeps partial runs visible in all three artifacts, returns a nonzero status when a clip request fails and marks the remaining inputs unattempted after HTTP 429. The same capture can rebuild evidence without provider calls. For manual review of significant meaning errors, make a CSV with `id,meaning_error` where `id` is the clip ID from `clips.csv` and `meaning_error` is `true` or `false`. Use the local capture and source references for review. Set `STT_REVIEW_PATH` to this CSV and use a fresh output folder.

When combining an initial run and a follow-up, match input IDs, audio hashes and reference hashes before joining the results. Keep one measured result per clip for WER and retain the separate run folders to account for requests and failures. The combined `clips.csv` identifies the source batch for each result.

```sh
go run ./cmd/stt-benchmark -corpus "$L2_ARCTIC_ROOT" \
  -manifest ../docs/benchmarks/stt/l2-arctic-selection.csv -replay \
  -capture "$STT_CAPTURE_PATH" -review "$STT_REVIEW_PATH" \
  -out "../docs/benchmarks/stt/$STT_RUN_ID-reviewed"
```
