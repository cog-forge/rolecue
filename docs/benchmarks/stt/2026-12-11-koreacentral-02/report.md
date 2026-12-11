# KAN-390 · Azure STT benchmark

Measured 2026-12-11T07:28:09Z against [L2-ARCTIC v5.0](https://psi.engr.tamu.edu/l2-arctic-corpus/), licensed CC BY-NC 4.0.

- Azure Fast Transcription `2024-11-15`, region `koreacentral`, locale `en-US`, timeout `30s`
- API revision `d3866fbbc7257f918c6dc63627259002edff850d` (dirty working tree: true)
- 76 planned clips (290.138 s), 76 transcription attempts (290.138 s of input audio). Provider-billed seconds can differ.
- Input audio was 16-bit PCM WAV. Each original has a seeded pink-noise variant at +10 dB SNR. The interview browser can instead send WebM/Opus.

Requests were spaced at least `4s` apart.

## Word error rate

WER is the sum of word substitutions, deletions and insertions divided by the number of reference words. Tokens are lowercased sequences of Unicode letters or numbers. Punctuation acts as a separator. For example, `OAuth` matches `oauth`, while `A.P.I.` produces three tokens. A no-speech result uses an empty hypothesis.

| Group | Scored clips | Words | S | D | I | WER | No speech | Failed | Unattempted | Missing confidence on draft | Marked term errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 76 | 630 | 110 | 8 | 8 | 20.00% | 0 | 0 | 0 | 0 | 10/52 |
| L1 ko | 24 | 196 | 19 | 0 | 0 | 9.69% | 0 | 0 | 0 | 0 | 1/16 |
| L1 ko / original | 12 | 98 | 9 | 0 | 0 | 9.18% | 0 | 0 | 0 | 0 | 0/8 |
| L1 ko / pink_noise | 12 | 98 | 10 | 0 | 0 | 10.20% | 0 | 0 | 0 | 0 | 1/8 |
| L1 vi | 28 | 238 | 60 | 8 | 3 | 29.83% | 0 | 0 | 0 | 0 | 6/20 |
| L1 vi / original | 14 | 119 | 27 | 4 | 1 | 26.89% | 0 | 0 | 0 | 0 | 2/10 |
| L1 vi / pink_noise | 14 | 119 | 33 | 4 | 2 | 32.77% | 0 | 0 | 0 | 0 | 4/10 |
| L1 zh | 24 | 196 | 31 | 0 | 5 | 18.37% | 0 | 0 | 0 | 0 | 3/16 |
| L1 zh / original | 12 | 98 | 14 | 0 | 3 | 17.35% | 0 | 0 | 0 | 0 | 2/8 |
| L1 zh / pink_noise | 12 | 98 | 17 | 0 | 2 | 19.39% | 0 | 0 | 0 | 0 | 1/8 |
| original | 38 | 315 | 50 | 4 | 4 | 18.41% | 0 | 0 | 0 | 0 | 4/26 |
| pink_noise | 38 | 315 | 60 | 4 | 4 | 21.59% | 0 | 0 | 0 | 0 | 6/26 |

Across 38 complete pairs, WER was 18.41% on originals and 21.59% with noise (+3.17 percentage points).

## Retake hints

`0.70` is the preselected default for a discretionary hint. A score below the threshold triggers a hint. The same Azure results are reused at every threshold. Hints are evaluated on transcribed drafts with a score. Missing scores and no-speech results are counted above. Significant errors below are marked-term errors and any additional errors identified in manual meaning review.

| Group | Threshold | Correct hint | Extra hint / correct draft | Miss / incorrect draft | Correctly quiet | Known significant misses / significant drafts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 0.60 | 10 | 0/24 | 42/52 | 24 | 3/10 |
| All | 0.70 | 28 | 3/24 | 24/52 | 21 | 0/10 |
| All | 0.80 | 46 | 10/24 | 6/52 | 14 | 0/10 |
| L1 ko | 0.60 | 2 | 0/12 | 10/12 | 12 | 0/1 |
| L1 ko | 0.70 | 2 | 3/12 | 10/12 | 9 | 0/1 |
| L1 ko | 0.80 | 9 | 8/12 | 3/12 | 4 | 0/1 |
| L1 ko / original | 0.60 | 1 | 0/6 | 5/6 | 6 | 0/0 |
| L1 ko / original | 0.70 | 1 | 1/6 | 5/6 | 5 | 0/0 |
| L1 ko / original | 0.80 | 4 | 4/6 | 2/6 | 2 | 0/0 |
| L1 ko / pink_noise | 0.60 | 1 | 0/6 | 5/6 | 6 | 0/1 |
| L1 ko / pink_noise | 0.70 | 1 | 2/6 | 5/6 | 4 | 0/1 |
| L1 ko / pink_noise | 0.80 | 5 | 4/6 | 1/6 | 2 | 0/1 |
| L1 vi | 0.60 | 7 | 0/3 | 18/25 | 3 | 1/6 |
| L1 vi | 0.70 | 20 | 0/3 | 5/25 | 3 | 0/6 |
| L1 vi | 0.80 | 22 | 0/3 | 3/25 | 3 | 0/6 |
| L1 vi / original | 0.60 | 3 | 0/2 | 9/12 | 2 | 0/2 |
| L1 vi / original | 0.70 | 9 | 0/2 | 3/12 | 2 | 0/2 |
| L1 vi / original | 0.80 | 10 | 0/2 | 2/12 | 2 | 0/2 |
| L1 vi / pink_noise | 0.60 | 4 | 0/1 | 9/13 | 1 | 1/4 |
| L1 vi / pink_noise | 0.70 | 11 | 0/1 | 2/13 | 1 | 0/4 |
| L1 vi / pink_noise | 0.80 | 12 | 0/1 | 1/13 | 1 | 0/4 |
| L1 zh | 0.60 | 1 | 0/9 | 14/15 | 9 | 2/3 |
| L1 zh | 0.70 | 6 | 0/9 | 9/15 | 9 | 0/3 |
| L1 zh | 0.80 | 15 | 2/9 | 0/15 | 7 | 0/3 |
| L1 zh / original | 0.60 | 0 | 0/5 | 7/7 | 5 | 2/2 |
| L1 zh / original | 0.70 | 3 | 0/5 | 4/7 | 5 | 0/2 |
| L1 zh / original | 0.80 | 7 | 1/5 | 0/7 | 4 | 0/2 |
| L1 zh / pink_noise | 0.60 | 1 | 0/4 | 7/8 | 4 | 0/1 |
| L1 zh / pink_noise | 0.70 | 3 | 0/4 | 5/8 | 4 | 0/1 |
| L1 zh / pink_noise | 0.80 | 8 | 1/4 | 0/8 | 3 | 0/1 |
| original | 0.60 | 4 | 0/13 | 21/25 | 13 | 2/4 |
| original | 0.70 | 13 | 1/13 | 12/25 | 12 | 0/4 |
| original | 0.80 | 21 | 5/13 | 4/25 | 8 | 0/4 |
| pink_noise | 0.60 | 6 | 0/11 | 21/27 | 11 | 1/6 |
| pink_noise | 0.70 | 15 | 2/11 | 12/27 | 9 | 0/6 |
| pink_noise | 0.80 | 25 | 5/11 | 2/27 | 6 | 0/6 |

At `0.70`, 3 of 24 correct draft(s) received an extra hint and 24 of 52 incorrect draft(s) with a score were missed. Azure returned usable confidence for 76 of 76 transcribed draft(s). 0 known significant error(s) were in clips outside the threshold comparison. Manual meaning review covered 0 clip(s).

## Limits and reproduction

These are clips from a small selection of read English across first-language groups, plus simulated noise. The marked vocabulary measures the terms available in the corpus and gives limited evidence about software interview jargon. Counts with denominator zero have no observations. See `manifest.csv` for source IDs, exact audio and reference hashes, seed and corrections. See `clips.csv` for the individual measurements. Use the reproduction commands in the [benchmark guide](../README.md).
