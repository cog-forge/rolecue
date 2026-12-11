# KAN-390 · Tổng hợp benchmark Azure STT

## Tóm tắt cho hội đồng

**WER 20,41%** (160 lỗi / 784 từ) trên **96/96 clip** tiếng Anh L2-ARCTIC. Nhóm tiếng Anh giọng Việt có WER **26,79%** (105 lỗi / 392 từ, 48 clip).

Tập thử gồm 8 người đọc 6 câu chung, tạo 48 cặp audio gốc và có thêm nhiễu. WER tăng từ **19,13%** trên bản gốc lên **21,68%** sau khi thêm nhiễu. Mỗi clip đóng góp một kết quả. Lượt đầu giữ 20 transcript thành công. Lượt sau chỉ gửi 76 clip đã gặp HTTP 429 và giãn các request tối thiểu 4 giây. Hai nhóm L1 dùng để đối chiếu là Quan Thoại và tiếng Hàn.

| Ngưỡng | Nhắc thừa / bản chép đúng có confidence | Bỏ sót / bản chép sai có confidence |
| --- | ---: | ---: |
| `0.60` | 0/35 | 46/61 |
| `0.70` | 5/35 | 26/61 |
| `0.80` | 13/35 | 6/61 |

Ở `0.70`, riêng nhóm tiếng Anh giọng Việt có 2 cảnh báo thừa trên 14 bản chép đúng và 7 bản bị bỏ sót trên 34 bản chép sai. Khi tăng từ `0.70` lên `0.80` trên toàn tập, số bản sai bị bỏ sót giảm 20 và số nhắc thừa tăng 8. Ngưỡng mặc định `0.70` ưu tiên giảm số lần làm gián đoạn ứng viên, đồng thời giữ quyền xem và xác nhận transcript ở mọi lượt.

Đối chiếu 61 bản chép có lỗi từ với transcript chuẩn, 54 bản có lỗi đáng kể. Lỗi đáng kể gồm thuật ngữ chép sai và lỗi làm đổi ý câu. Các khác biệt tương đương như `fourth` và `4th` vẫn tính vào WER theo quy tắc tách từ, nhưng được ghi riêng trong phần rà soát ý nghĩa.

## Nguồn kết quả và cấu hình

- [2026-12-11-koreacentral-01](../2026-12-11-koreacentral-01/report.md) · `2026-12-11T07:15:06.141339089Z` · 96 lượt gửi · 356.881 giây audio đầu vào · 20 clip có kết quả.
- [2026-12-11-koreacentral-02](../2026-12-11-koreacentral-02/report.md) · `2026-12-11T07:28:09.529662329Z` · 76 lượt gửi · 290.138 giây audio đầu vào · 76 clip có kết quả.
- Azure Fast Transcription `2024-11-15`, `koreacentral`, locale `en-US`. API revision `d3866fbbc7257f918c6dc63627259002edff850d`, có thay đổi chưa commit lúc đo. Định dạng WAV 16-bit PCM. Bản có nhiễu dùng nhiễu hồng `+10 dB SNR`. Thời lượng audio đã gửi có thể khác thời lượng tính phí.
- [Nguồn L2-ARCTIC v5.0](https://psi.engr.tamu.edu/l2-arctic-corpus/) · [Bản mirror đã pin](https://github.com/tienanhdev1401/l2arctic_data/tree/81b4ebae862d238ca58e0367d308b9787511e369). `clips.csv` chỉ rõ batch của từng kết quả, `manifest.csv` có hash đầu vào và `meaning-review.csv` ghi nhãn review.

## Word error rate

WER is the sum of word substitutions, deletions and insertions divided by the number of reference words. Tokens are lowercased sequences of Unicode letters or numbers. Punctuation acts as a separator. For example, `OAuth` matches `oauth`, while `A.P.I.` produces three tokens. A no-speech result uses an empty hypothesis.

| Group | Scored clips | Words | S | D | I | WER | No speech | Failed | Unattempted | Missing confidence on draft | Marked term errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 96 | 784 | 142 | 10 | 8 | 20.41% | 0 | 0 | 0 | 0 | 12/64 |
| L1 ko | 24 | 196 | 19 | 0 | 0 | 9.69% | 0 | 0 | 0 | 0 | 1/16 |
| L1 ko / original | 12 | 98 | 9 | 0 | 0 | 9.18% | 0 | 0 | 0 | 0 | 0/8 |
| L1 ko / pink_noise | 12 | 98 | 10 | 0 | 0 | 10.20% | 0 | 0 | 0 | 0 | 1/8 |
| L1 vi | 48 | 392 | 92 | 10 | 3 | 26.79% | 0 | 0 | 0 | 0 | 8/32 |
| L1 vi / original | 24 | 196 | 44 | 4 | 1 | 25.00% | 0 | 0 | 0 | 0 | 3/16 |
| L1 vi / pink_noise | 24 | 196 | 48 | 6 | 2 | 28.57% | 0 | 0 | 0 | 0 | 5/16 |
| L1 zh | 24 | 196 | 31 | 0 | 5 | 18.37% | 0 | 0 | 0 | 0 | 3/16 |
| L1 zh / original | 12 | 98 | 14 | 0 | 3 | 17.35% | 0 | 0 | 0 | 0 | 2/8 |
| L1 zh / pink_noise | 12 | 98 | 17 | 0 | 2 | 19.39% | 0 | 0 | 0 | 0 | 1/8 |
| original | 48 | 392 | 67 | 4 | 4 | 19.13% | 0 | 0 | 0 | 0 | 5/32 |
| pink_noise | 48 | 392 | 75 | 6 | 4 | 21.68% | 0 | 0 | 0 | 0 | 7/32 |

Across 48 complete pairs, WER was 19.13% on originals and 21.68% with noise (+2.55 percentage points).

## Retake hints

`0.70` is the preselected default for a discretionary hint. A score below the threshold triggers a hint. The same Azure results are reused at every threshold. Hints are evaluated on transcribed drafts with a score. Missing scores and no-speech results are counted above. Significant errors below are marked-term errors and any additional errors identified in manual meaning review.

| Group | Threshold | Correct hint | Extra hint / correct draft | Miss / incorrect draft | Correctly quiet | Known significant misses / significant drafts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 0.60 | 15 | 0/35 | 46/61 | 35 | 39/54 |
| All | 0.70 | 35 | 5/35 | 26/61 | 30 | 21/54 |
| All | 0.80 | 55 | 13/35 | 6/61 | 22 | 4/54 |
| L1 ko | 0.60 | 2 | 0/12 | 10/12 | 12 | 8/10 |
| L1 ko | 0.70 | 2 | 3/12 | 10/12 | 9 | 8/10 |
| L1 ko | 0.80 | 9 | 8/12 | 3/12 | 4 | 3/10 |
| L1 ko / original | 0.60 | 1 | 0/6 | 5/6 | 6 | 4/5 |
| L1 ko / original | 0.70 | 1 | 1/6 | 5/6 | 5 | 4/5 |
| L1 ko / original | 0.80 | 4 | 4/6 | 2/6 | 2 | 2/5 |
| L1 ko / pink_noise | 0.60 | 1 | 0/6 | 5/6 | 6 | 4/5 |
| L1 ko / pink_noise | 0.70 | 1 | 2/6 | 5/6 | 4 | 4/5 |
| L1 ko / pink_noise | 0.80 | 5 | 4/6 | 1/6 | 2 | 1/5 |
| L1 vi | 0.60 | 12 | 0/14 | 22/34 | 14 | 19/31 |
| L1 vi | 0.70 | 27 | 2/14 | 7/34 | 12 | 5/31 |
| L1 vi | 0.80 | 31 | 3/14 | 3/34 | 11 | 1/31 |
| L1 vi / original | 0.60 | 5 | 0/7 | 12/17 | 7 | 10/15 |
| L1 vi / original | 0.70 | 12 | 0/7 | 5/17 | 7 | 4/15 |
| L1 vi / original | 0.80 | 15 | 1/7 | 2/17 | 6 | 1/15 |
| L1 vi / pink_noise | 0.60 | 7 | 0/7 | 10/17 | 7 | 9/16 |
| L1 vi / pink_noise | 0.70 | 15 | 2/7 | 2/17 | 5 | 1/16 |
| L1 vi / pink_noise | 0.80 | 16 | 2/7 | 1/17 | 5 | 0/16 |
| L1 zh | 0.60 | 1 | 0/9 | 14/15 | 9 | 12/13 |
| L1 zh | 0.70 | 6 | 0/9 | 9/15 | 9 | 8/13 |
| L1 zh | 0.80 | 15 | 2/9 | 0/15 | 7 | 0/13 |
| L1 zh / original | 0.60 | 0 | 0/5 | 7/7 | 5 | 6/6 |
| L1 zh / original | 0.70 | 3 | 0/5 | 4/7 | 5 | 3/6 |
| L1 zh / original | 0.80 | 7 | 1/5 | 0/7 | 4 | 0/6 |
| L1 zh / pink_noise | 0.60 | 1 | 0/4 | 7/8 | 4 | 6/7 |
| L1 zh / pink_noise | 0.70 | 3 | 0/4 | 5/8 | 4 | 5/7 |
| L1 zh / pink_noise | 0.80 | 8 | 1/4 | 0/8 | 3 | 0/7 |
| original | 0.60 | 6 | 0/18 | 24/30 | 18 | 20/26 |
| original | 0.70 | 16 | 1/18 | 14/30 | 17 | 11/26 |
| original | 0.80 | 26 | 6/18 | 4/30 | 12 | 3/26 |
| pink_noise | 0.60 | 9 | 0/17 | 22/31 | 17 | 19/28 |
| pink_noise | 0.70 | 19 | 4/17 | 12/31 | 13 | 10/28 |
| pink_noise | 0.80 | 29 | 7/17 | 2/31 | 10 | 1/28 |

At `0.70`, 5 of 35 correct draft(s) received an extra hint and 26 of 61 incorrect draft(s) with a score were missed. Azure returned usable confidence for 96 of 96 transcribed draft(s). 0 known significant error(s) were in clips outside the threshold comparison. Manual meaning review covered 61 clip(s).

## Limits and reproduction

These are clips from a small selection of read English across first-language groups, plus simulated noise. The marked vocabulary measures the terms available in the corpus and gives limited evidence about software interview jargon. Counts with denominator zero have no observations. See `manifest.csv` for source IDs, exact audio and reference hashes, seed and corrections. See `clips.csv` for the individual measurements. Use the reproduction commands in the [benchmark guide](../README.md).
