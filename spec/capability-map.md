# KAN-390 · Đo độ chính xác STT và gợi ý thu lại

[Jira KAN-390](https://sp26-sep490.atlassian.net/browse/KAN-390) · [Epic KAN-388](SPEC-KAN-388-interview-realism.md) · [Bản nháp KAN-389](SPEC-KAN-389-confirm-answer.md)

Brain SEP490, `03_Decisions/Product-Decisions.md` §19, chốt phỏng vấn tiếng Anh và giao diện song ngữ. `02_System/Integrations.md` §3.2 ghi cấu hình Azure Fast Transcription và locale `en-US`. Bản nháp KAN-389 đã có trong code tại `410dd667`.

| Phần | Trách nhiệm | Phụ thuộc |
| --- | --- | --- |
| [`stt-confidence-hint`](SPEC-stt-confidence-hint.md) | Chuẩn hóa confidence từ Azure Fast Transcription. Backend áp dụng ngưỡng mặc định `0.70` và gắn gợi ý thu lại vào bản nháp KAN-389. | Adapter Azure hiện tại và luồng bản nháp KAN-389 |
| [`stt-benchmark`](SPEC-stt-benchmark.md) | Dùng L2-ARCTIC để đo WER, kiểm tra các ngưỡng gợi ý và lưu bằng chứng cho hội đồng trong `docs/benchmarks/stt/`. | Dùng cùng adapter và quy tắc tính confidence trong `stt-confidence-hint` |

Sau khi adapter trả confidence cho cả bản ghi, có thể kiểm chứng benchmark bằng fixture song song với phần gợi ý trong phòng. Lượt đo Azure thật cần duyệt quota. Báo cáo đối chiếu `0.70` với các mốc lân cận để giải thích quyết định và làm căn cứ cho lần điều chỉnh sau.
