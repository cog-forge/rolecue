# KAN-390 · Azure STT benchmark

Measured 2026-12-11T07:15:06Z against [L2-ARCTIC v5.0](https://psi.engr.tamu.edu/l2-arctic-corpus/), licensed CC BY-NC 4.0.

**Incomplete run.** Provider failures and unattempted clips are outside the WER denominator.

## Tóm tắt cho hội đồng

Azure chép được **20 clip** của hai người Việt nói tiếng Anh, gồm 10 bản gốc và 10 bản có thêm nhiễu. **WER là 22,08%**, với 34 lỗi trên 154 từ tham chiếu. Azure trả HTTP 429 cho 76 clip còn lại, nên WER ở đây chỉ mô tả 20 clip có kết quả. Hai nhóm tiếng mẹ đẻ khác chưa có số đo.

| Ngưỡng | Nhắc thu lại thừa trên 11 bản chép đúng | Bỏ sót trên 9 bản chép sai |
| --- | ---: | ---: |
| `0.60` | 0 | 4 |
| **`0.70`** | **2** | **2** |
| `0.80` | 3 | 0 |

`0.70` giữ mức đánh đổi ở giữa trên mẫu đã đo. So với `0.60`, mốc này phát hiện thêm hai bản chép sai và nhắc thừa thêm hai lần. Mốc `0.80` phát hiện hai bản sai còn lại và nhắc thừa thêm một lần. Với tính năng chỉ gợi ý thu lại, ứng viên vẫn tự quyết định xác nhận bản chép. Cả chín bản chép sai đã được đối chiếu nội dung với transcript corpus. [Nhãn review](meaning-review.csv)

## Run metadata

- Azure Fast Transcription `2024-11-15`, region `koreacentral`, locale `en-US`, timeout `30s`
- API revision `d3866fbbc7257f918c6dc63627259002edff850d` (dirty working tree: true)
- 96 planned clips (356.881 s), 96 transcription attempts (356.881 s of input audio). Provider-billed seconds can differ.
- Input audio was 16-bit PCM WAV. Each original has a seeded pink-noise variant at +10 dB SNR. The interview browser can instead send WebM/Opus.
- The 20 clips with a transcription totaled 66.743 seconds of input audio. Reference text is from the corpus. Meaning review used the corpus text and Azure hypotheses.
- The selected source files were staged from the [pinned mirror of the scripted corpus](https://github.com/tienanhdev1401/l2arctic_data/tree/81b4ebae862d238ca58e0367d308b9787511e369). The evidence manifest records the hashes of the inputs used for this run.

## Word error rate

WER is the sum of word substitutions, deletions and insertions divided by the number of reference words. Tokens are lowercased sequences of Unicode letters or numbers. Punctuation acts as a separator. For example, `OAuth` matches `oauth`, while `A.P.I.` produces three tokens. A no-speech result uses an empty hypothesis.

| Group | Scored clips | Words | S | D | I | WER | No speech | Failed | Unattempted | Missing confidence on draft | Marked term errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 20 | 154 | 32 | 2 | 0 | 22.08% | 0 | 76 | 0 | 0 | 2/12 |
| L1 ko | 0 | 0 | 0 | 0 | 0 | — | 0 | 24 | 0 | 0 | 0/0 |
| L1 ko / original | 0 | 0 | 0 | 0 | 0 | — | 0 | 12 | 0 | 0 | 0/0 |
| L1 ko / pink_noise | 0 | 0 | 0 | 0 | 0 | — | 0 | 12 | 0 | 0 | 0/0 |
| L1 vi | 20 | 154 | 32 | 2 | 0 | 22.08% | 0 | 28 | 0 | 0 | 2/12 |
| L1 vi / original | 10 | 77 | 17 | 0 | 0 | 22.08% | 0 | 14 | 0 | 0 | 1/6 |
| L1 vi / pink_noise | 10 | 77 | 15 | 2 | 0 | 22.08% | 0 | 14 | 0 | 0 | 1/6 |
| L1 zh | 0 | 0 | 0 | 0 | 0 | — | 0 | 24 | 0 | 0 | 0/0 |
| L1 zh / original | 0 | 0 | 0 | 0 | 0 | — | 0 | 12 | 0 | 0 | 0/0 |
| L1 zh / pink_noise | 0 | 0 | 0 | 0 | 0 | — | 0 | 12 | 0 | 0 | 0/0 |
| original | 10 | 77 | 17 | 0 | 0 | 22.08% | 0 | 38 | 0 | 0 | 1/6 |
| pink_noise | 10 | 77 | 15 | 2 | 0 | 22.08% | 0 | 38 | 0 | 0 | 1/6 |

Across 10 complete pairs, WER was 22.08% on originals and 22.08% with noise (+0.00 percentage points).

- Failed `rate_limited`: 76

## Retake hints

`0.70` is the preselected default for a discretionary hint. A score below the threshold triggers a hint. The same Azure results are reused at every threshold. Hints are evaluated on transcribed drafts with a score. Missing scores and no-speech results are counted above. Significant errors below are marked-term errors and any additional errors identified in manual meaning review.

| Group | Threshold | Correct hint | Extra hint / correct draft | Miss / incorrect draft | Correctly quiet | Known significant misses / significant drafts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 0.60 | 5 | 0/11 | 4/9 | 11 | 4/9 |
| All | 0.70 | 7 | 2/11 | 2/9 | 9 | 2/9 |
| All | 0.80 | 9 | 3/11 | 0/9 | 8 | 0/9 |
| L1 ko | 0.60 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko | 0.70 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko | 0.80 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko / original | 0.60 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko / original | 0.70 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko / original | 0.80 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko / pink_noise | 0.60 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko / pink_noise | 0.70 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 ko / pink_noise | 0.80 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 vi | 0.60 | 5 | 0/11 | 4/9 | 11 | 4/9 |
| L1 vi | 0.70 | 7 | 2/11 | 2/9 | 9 | 2/9 |
| L1 vi | 0.80 | 9 | 3/11 | 0/9 | 8 | 0/9 |
| L1 vi / original | 0.60 | 2 | 0/5 | 3/5 | 5 | 3/5 |
| L1 vi / original | 0.70 | 3 | 0/5 | 2/5 | 5 | 2/5 |
| L1 vi / original | 0.80 | 5 | 1/5 | 0/5 | 4 | 0/5 |
| L1 vi / pink_noise | 0.60 | 3 | 0/6 | 1/4 | 6 | 1/4 |
| L1 vi / pink_noise | 0.70 | 4 | 2/6 | 0/4 | 4 | 0/4 |
| L1 vi / pink_noise | 0.80 | 4 | 2/6 | 0/4 | 4 | 0/4 |
| L1 zh | 0.60 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh | 0.70 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh | 0.80 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh / original | 0.60 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh / original | 0.70 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh / original | 0.80 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh / pink_noise | 0.60 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh / pink_noise | 0.70 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| L1 zh / pink_noise | 0.80 | 0 | 0/0 | 0/0 | 0 | 0/0 |
| original | 0.60 | 2 | 0/5 | 3/5 | 5 | 3/5 |
| original | 0.70 | 3 | 0/5 | 2/5 | 5 | 2/5 |
| original | 0.80 | 5 | 1/5 | 0/5 | 4 | 0/5 |
| pink_noise | 0.60 | 3 | 0/6 | 1/4 | 6 | 1/4 |
| pink_noise | 0.70 | 4 | 2/6 | 0/4 | 4 | 0/4 |
| pink_noise | 0.80 | 4 | 2/6 | 0/4 | 4 | 0/4 |

At `0.70`, 2 of 11 correct draft(s) received an extra hint and 2 of 9 incorrect draft(s) with a score were missed. Azure returned usable confidence for 20 of 20 transcribed draft(s). 0 known significant error(s) were in clips outside the threshold comparison. Manual meaning review covered 9 clip(s).

## Limits and reproduction

These are clips from a small selection of read English across first-language groups, plus simulated noise. The marked vocabulary measures the terms available in the corpus and gives limited evidence about software interview jargon. Counts with denominator zero have no observations. See `manifest.csv` for source IDs, exact audio and reference hashes, seed and corrections. See `clips.csv` for the individual measurements. Use the reproduction commands in the [benchmark guide](../README.md).
