# KAN-390 · Benchmark độ chính xác nhận dạng tiếng Anh — V1

**Trạng thái** · Đã triển khai runner và hoàn thành benchmark 96 clip. Báo cáo tổng hợp dùng 20 kết quả hợp lệ từ lượt đầu và 76 kết quả từ lượt bổ sung sau HTTP 429. Bằng chứng nằm trong `docs/benchmarks/stt/`. [Bản đồ KAN-390](capability-map.md) · [Spec gợi ý thu lại](SPEC-stt-confidence-hint.md) · [Báo cáo tổng hợp](../docs/benchmarks/stt/2026-12-11-koreacentral-combined/report.md)

## Mục tiêu

Đo Azure Fast Transcription trên mẫu tiếng Anh có nhiều nhóm giọng, gồm người Việt nói tiếng Anh, ở điều kiện gốc và có thêm nhiễu. Hội đồng có thể xem WER, phạm vi áp dụng của kết quả và tác động của ngưỡng `0.70`. Thành viên khác có thể dùng cùng bộ mẫu và cấu hình để lặp lại phép đo. [Spec KAN-388](SPEC-KAN-388-interview-realism.md#cấu-trúc-quy-ước-và-kiểm-thử)

## Bộ mẫu

- Dùng L2-ARCTIC v5.0. Corpus có WAV và transcript theo câu, với bốn người có tiếng mẹ đẻ là tiếng Việt và năm nhóm tiếng mẹ đẻ khác. Chọn cùng một tập prompt có bản thu và transcript đủ ở mọi người được chọn để so sánh trên cùng nội dung. Đề xuất bắt đầu với 6 prompt và 8 người, gồm đủ 4 người Việt và 4 người thuộc ít nhất 2 nhóm L1 khác. Chốt danh sách trước khi xem kết quả Azure. Giấy phép CC BY-NC 4.0. [L2-ARCTIC](https://psi.engr.tamu.edu/l2-arctic-corpus/) · [Cấu trúc dữ liệu](https://psi.engr.tamu.edu/l2-arctic-corpus-docs/)
- Nghe đối chiếu từng mẫu đã chọn với transcript đi kèm và hiệu chỉnh theo lời thực tế nếu có khác biệt. Manifest ghi các chỉnh sửa tối thiểu và lý do để lần chạy sau tái tạo cùng bản chép chuẩn. Mỗi mẫu gốc có một bản thêm nhiễu tái tạo được và dùng cùng transcript. Đề xuất nhiễu hồng ở `+10 dB SNR`, với seed và cách trộn được ghi trong manifest. Báo kết quả theo từng điều kiện và chênh lệch trên các cặp có đủ dữ liệu.
- Chọn và gắn nhãn thuật ngữ kỹ thuật từ transcript thực tế nếu có. Báo tên hoặc loại thuật ngữ đã kiểm tra, mẫu số và lỗi. L2-ARCTIC chủ yếu là lời đọc theo prompt nên độ phủ tiếng Anh chuyên ngành phỏng vấn cần được kiểm tra khi chọn clip. Nếu corpus thiếu mẫu thuật ngữ phù hợp, báo rõ mục này chưa đủ bằng chứng và đưa phần DoD đó ra review trước khi đóng KAN-390. L2-ARCTIC vẫn là nguồn cho WER chính. [Mô tả tập câu đọc](https://psi.engr.tamu.edu/l2-arctic-corpus-docs/)

## Cách đo

- Dùng adapter Go của runtime, Azure Fast Transcription `2024-11-15` và `en-US`. Benchmark đưa file WAV vào adapter. Báo cáo ghi rõ phép đo này dùng đầu vào của corpus, còn trình duyệt có thể gửi WebM/Opus trong phiên thật. Mỗi clip có tối đa một request trong lần đo được duyệt. Dừng gửi thêm khi bị giới hạn request. Lưu mã phiên bản code, cấu hình chạy, vùng Azure, loại audio, số clip, số request và tổng giây audio. So sánh các ngưỡng trên cùng kết quả nhận dạng, trong bộ nhớ local.
- Chuẩn hóa giống nhau cho bản chép chuẩn và bản Azure. Quy tắc V1 đề xuất viết thường, bỏ khác biệt về dấu câu và khoảng trắng, giữ chữ số và chữ cái trong thuật ngữ. Công bố quy tắc và cách xử lý acronym hoặc dạng đọc số bằng ví dụ trước khi chạy. Dùng edit distance ở mức từ và quy tắc phá hòa cố định để đếm `S` (thay), `D` (thiếu), `I` (thừa), `N` (số từ chuẩn). Ca không nhận được tiếng trên clip có lời được tính là bản chép rỗng cho WER. Tách lỗi yêu cầu như 429, timeout và lỗi định dạng khỏi WER, ghi số lượng và mẫu số thực tế. [Cách tính WER](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-custom-speech-evaluate-data#evaluate-word-error-rate-wer)

## Chỉ số

- **WER** theo clip và toàn bộ tập. WER gộp bằng `100 × (ΣS + ΣD + ΣI) / ΣN`. Báo theo nhóm L1, điều kiện nhiễu và nhóm có thuật ngữ nếu đủ mẫu. Mỗi dòng kèm số clip và số từ chuẩn. Báo số từ kỹ thuật chép sai trên tổng số lần xuất hiện đã đánh dấu trong tập có đủ mẫu.
- **Độ phủ confidence** gồm số bản chép hợp lệ có điểm và số bản chép hợp lệ thiếu điểm. Cùng một bản chép có confidence được kiểm tra tại `0.60`, `0.70` và `0.80` bằng quy tắc `< ngưỡng`. Báo bốn trường hợp đúng/sai của cảnh báo. Gợi ý thừa là cảnh báo trên bản chép đúng sau chuẩn hóa. Bỏ sót là bản chép có lỗi mà không hiện cảnh báo. Ghi riêng lỗi bỏ sót ảnh hưởng đến ý câu hoặc thuật ngữ đã gắn nhãn sau khi review clip. Những clip thiếu điểm, không có tiếng hoặc lỗi dịch vụ có hàng thống kê riêng.
- **Diễn giải quyết định** ghi `0.70` là mặc định đã chốt trước khi đo và trình bày phần đánh đổi tại ba ngưỡng. Ví dụ báo cáo ghi số lần nhắc thu lại thừa trên tổng số bản chép đúng và số lần bỏ sót trên tổng số bản chép sai, cả toàn tập và nhóm tiếng Anh giọng Việt. Mỗi tỷ lệ có tử số và mẫu số. Kết luận dựa trên tập thử đã công bố, với phần giới hạn riêng cho độ dài clip, nhiễu tạo và thuật ngữ.

## Bằng chứng bàn giao

Mỗi lượt chạy Azure thật ghi vào `docs/benchmarks/stt/<YYYY-MM-DD>-<run-id>/`. Báo cáo chính mở trực tiếp trên GitHub. Giữ đường dẫn lần đo trong `api/docs/azure-stt.md` để trích dẫn khi bảo vệ.

| Tệp | Nội dung |
| --- | --- |
| `report.md` | Tóm tắt cho hội đồng, WER theo nhóm và điều kiện, tác động của nhiễu, bảng so sánh ngưỡng với dòng `0.70`, số ca không đo được và giới hạn của tập mẫu. Kèm dataset, lệnh chạy, phiên bản API, vùng, locale, Git SHA và số giây audio. |
| `manifest.csv` | Phiên bản và nguồn corpus, mã người nói và clip, L1, điều kiện, mã cặp, dấu vết nguồn transcript, checksum và thông tin tạo bản nhiễu để tái lập đúng tập mẫu. |
| `clips.csv` | Mỗi dòng là một clip đã lên danh sách. Có trạng thái, thời lượng, `S/D/I/N`, WER, confidence hoặc giá trị trống, kết quả của từng ngưỡng và cờ lỗi thuật ngữ nếu đã gắn nhãn. Đây là dữ liệu đối chiếu các số trong `report.md`. |

Manifest tham chiếu tới corpus gốc và ghi công nguồn. Audio, bản chép đầy đủ và payload Azure nằm ngoài bằng chứng trong repo. CI dùng fixture tự tạo để người chạy không cần tải L2-ARCTIC hoặc có thông tin xác thực Azure.

## Cấu trúc, lệnh và kiểm thử

Dùng adapter tại `api/internal/pkg/stt/azure/` và boundary `api/internal/pkg/stt/`. Runner Go thủ công dự kiến ở `api/cmd/stt-benchmark/`, phép tính WER và fixture kiểm thử ở `api/internal/pkg/stt/benchmark/`. Giữ các số đếm là số nguyên và chỉ tính tỷ lệ ở bước tạo báo cáo. `Transcribe` là ranh giới hiện có để fixture trả cùng dạng kết quả với Azure. [Ranh giới `stt.Transcriber`](../api/internal/pkg/stt/stt.go#L20)

```go
type Transcriber interface {
	Transcribe(context.Context, Audio) (Transcript, error)
}
```

Chế độ `-dry-run` xác nhận manifest và in số request, tổng giây audio trước khi xin duyệt. Lệnh live, tùy chọn xuất lại báo cáo offline và lượt đo đã lưu nằm trong [hướng dẫn benchmark](../docs/benchmarks/stt/README.md).

```sh
(cd api && go test ./internal/pkg/stt/...)
(cd api && go run ./cmd/stt-benchmark -corpus "$L2_ARCTIC_ROOT" -manifest ../docs/benchmarks/stt/l2-arctic-selection.csv -dry-run)
```

- Unit test dùng fixture có kết quả biết trước cho `S/D/I/N`, WER gộp, silence, lỗi dịch vụ, điểm thiếu, điểm bằng ngưỡng và các ô của bảng cảnh báo. Test đối chiếu số dòng `clips.csv` với manifest, và tổng trong `report.md` với CSV.
- Nghiệm thu khi manifest có các nhóm và cặp đã định, CI tính đúng bằng fixture và các lượt Azure đã được duyệt tạo đủ ba tệp có số liệu thật. Báo cáo phải truy ngược được từng số tổng về clip và ghi rõ độ phủ thuật ngữ. Bản tổng hợp giữ một kết quả cho mỗi clip, đối chiếu mã mẫu và hash trước khi ghép hai lượt.

## Ranh giới

- **Luôn** pin phiên bản và mã mẫu, dùng cùng cấu hình Azure với luồng cần đo, so ba ngưỡng offline và giữ bằng chứng theo từng lần chạy. Dùng fixture trong CI.
- **Hỏi trước** khi dùng quota Azure thật. Duyệt số request, tổng thời lượng và môi trường Azure sau dry run, và xin quyết định riêng nếu cần thêm nguồn clip ngoài L2-ARCTIC để đủ độ phủ kỹ thuật.
- **Cấm** lấy audio hoặc transcript từ phiên ứng viên, ghi secrets hoặc payload Azure vào artifact, hoặc ghi số liệu minh họa như kết quả đo thật.
- **Ngoài V1** · Chuẩn hóa ngưỡng cho STT streaming, Voice Live, ngôn ngữ khác và tuyên bố độ chính xác trên mọi phiên production.

## Mục cần xác nhận nếu thực hiện phép đo khác

- Độ phủ thuật ngữ thực tế sau khi xem prompt và nghe clip L2-ARCTIC. Nếu mẫu còn thiếu, cần chốt cách đáp ứng tiêu chí thuật ngữ trong ticket.
- Môi trường Azure và giới hạn quota cho lượt đo mới dựa trên số clip và tổng thời lượng từ dry run.
