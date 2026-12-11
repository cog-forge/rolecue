# KAN-390 · Gợi ý thu lại bằng confidence STT — V1

**Trạng thái** · Đã duyệt và triển khai trên nhánh KAN-390. Ngưỡng mặc định `0.70`. [Bản đồ KAN-390](capability-map.md) · [Spec KAN-389](SPEC-KAN-389-confirm-answer.md)

## Mục tiêu

Ứng viên xem được bản chép và có thêm tín hiệu khi Azure có thể đã nghe sai. Gợi ý nằm ngay trên bản nháp của câu hiện tại, áp dụng cho câu chính và câu phụ trong cả practice lẫn recruitment. Ứng viên có thể xác nhận bản chép nếu đúng, thu lại khi còn lượt hoặc bổ sung theo KAN-389. Rubric chấm nội dung câu trả lời đã được chốt theo quy tắc của phiên. [Spec KAN-388](SPEC-KAN-388-interview-realism.md#hành-vi-cần-nghiệm-thu) · [Giao thức WebSocket](../docs/interview-ws-protocol.md#answerdraft)

## Hiện trạng

API dùng Azure Fast Transcription `2024-11-15` với locale `en-US` và xử lý từng bản ghi hoàn chỉnh. Adapter hiện đọc `combinedPhrases` và thời lượng. Azure trả confidence cho từng phần tử của `phrases` cùng thời lượng của cụm. Cấu trúc `Transcript` qua ranh giới STT và runtime hiện chỉ mang nội dung và thời lượng. KAN-389 đã lưu bản nháp ở `answer_drafts` và gửi `answer.draft` khi tạo, gửi lại hoặc kết nối lại. [Adapter Azure](../api/internal/pkg/stt/azure/azure.go) · [Ranh giới STT](../api/internal/pkg/stt/stt.go) · [Azure REST API](https://learn.microsoft.com/en-us/rest/api/speechtotext/transcriptions/transcribe?view=rest-speechtotext-2024-11-15)

## Quy tắc confidence

- Adapter giữ nội dung từ `combinedPhrases`. Confidence của một bản ghi bằng `Σ(confidence_cụm × duration_ms_cụm) / Σ(duration_ms_cụm)` cho các cụm có nội dung. Cụm dài hơn đóng góp nhiều hơn. Benchmark và runtime dùng cùng giá trị này từ adapter.
- Confidence có thể vắng mặt. Nếu thiếu `phrases`, không có cụm có nội dung, hoặc một cụm có nội dung thiếu điểm hợp lệ trong `[0, 1]` hay thời lượng dương, confidence của bản ghi là chưa biết. Một transcript hợp lệ vẫn thành bản nháp. Confidence `0` do Azure trả là giá trị hợp lệ.
- `INTERVIEW_STT_CONFIDENCE_THRESHOLD` mặc định `0.70`, nhận giá trị hữu hạn từ `0` đến `1`, với `0` để tắt gợi ý. Cấu hình sai báo lỗi khi khởi động. Khi bật và có confidence, backend đánh dấu confidence thấp nếu giá trị gốc **nhỏ hơn** ngưỡng. Giá trị bằng ngưỡng đi qua review thường. Fake mặc định trả confidence chưa biết. Preflight mic tiếp tục kiểm tra theo hợp đồng hiện tại.
- `0.70` là quyết định vận hành ban đầu cho gợi ý tùy chọn. Báo cáo benchmark dùng số cảnh báo thừa và số lỗi chép bị bỏ sót tại `0.60`, `0.70`, `0.80` để giải thích mức đánh đổi. [Spec benchmark](SPEC-stt-benchmark.md#chỉ-số)

## Hành vi bản nháp

| Tình huống | Kết quả |
| --- | --- |
| Bản ghi đầu tiên | Lưu transcript và cờ `low_confidence` vào bản nháp của câu hiện tại sau khi STT thành công. |
| Thu lại | Bản ghi hợp lệ thay transcript và cờ bằng kết quả mới. |
| Bổ sung | Nối transcript theo KAN-389. Cờ bật nếu phần đang giữ hoặc phần bổ sung đã được đánh dấu confidence thấp. |
| Thu lỗi, bản ghi bị từ chối hoặc gửi trùng | Dùng quy tắc KAN-389 để giữ bản nháp đã lưu, cờ và số lần thu còn lại. |
| Kết nối lại hoặc API khởi động lại | `answer.draft` mang cùng transcript, số lần thu và cờ từ bản nháp đã lưu. Bản nháp tạo trước migration đọc như `false`. Ngưỡng mới áp dụng cho bản ghi xử lý từ lúc đổi cấu hình. Khi đặt `0`, backend ẩn gợi ý cả với bản nháp cũ. |
| Đến hạn recruitment | Áp dụng cơ chế tự chốt bản nháp hoặc lưu bản ghi đang gửi theo KAN-389. Gợi ý không ảnh hưởng đến kết quả timeout. |

Giao thức v1 thêm `low_confidence` dạng boolean tùy chọn vào `answer.draft`. Backend chỉ gửi `true` khi cần gợi ý. Client xem trường vắng mặt như `false`. Chi tiết từng cụm nằm trong adapter, transcriber trả điểm gộp cho backend. Cờ nằm cùng vòng đời bản nháp và được xóa khi chốt hoặc bỏ bản nháp. Câu trả lời đã chốt, luồng nhập chữ, báo cáo tuyển dụng và dữ liệu chấm điểm dùng hợp đồng KAN-389. [Bản nháp và timeout KAN-389](SPEC-KAN-389-confirm-answer.md#behaviour)

Khi cờ bật và còn lượt, panel review hiện lời nhắc kiểm tra bản chép và thu lại nếu cần, dùng nút **Thu lại** hiện có. Khi hết lượt, chỉ nhắc kiểm tra bản chép trước khi xác nhận. Cùng một trạng thái được diễn đạt bằng chữ trong giao diện tiếng Anh và tiếng Việt. Nội dung transcript giữ nguyên tiếng Anh theo quyết định sản phẩm.

## Cấu trúc và quy ước

Go, Azure Fast Transcription và PostgreSQL/sqlc ở API. Next.js, TypeScript, Zod, next-intl và Vitest ở frontend. Các điểm liên quan là `api/internal/pkg/stt/`, `api/internal/provider/interview_live.go`, `api/internal/config/`, `api/internal/features/interview/{runtime,domain,repository}/`, `api/migrations/` và `frontend/src/features/interview/`. Cập nhật `docs/interview-ws-protocol.md`, `api/docs/azure-stt.md` và `.env.example` khi triển khai.

Giữ quyết định nghiệp vụ trong backend và gửi trạng thái đã quyết định cho UI. Ví dụ hiện có về một quy tắc thu lại được đặt trong domain. [Nguồn `domain/draft.go`](../api/internal/features/interview/domain/draft.go#L87)

```go
func RetakesLeft(take, retakeLimit int32) int32 {
	return max(0, retakeLimit-(take-1))
}
```

## Kiểm thử và nghiệm thu

- Fixture HTTP kiểm tra cách gộp nhiều cụm, điểm `0`, trường thiếu hoặc sai kiểu, và transcript hợp lệ khi confidence chưa biết. Lỗi STT, timeout, dữ liệu usage và kiểm tra mic giữ hợp đồng hiện tại.
- Test config và runtime kiểm tra ngưỡng mặc định, tùy chỉnh, tắt, giá trị không hợp lệ, ngay dưới/bằng/trên ngưỡng. Cover câu chính, câu phụ, replace, append, lỗi, gửi lại và deadline recruitment.
- Test DB xác nhận cờ tồn tại qua lần đọc bản nháp mới và bản nháp cũ đọc được sau migration. Test runtime xác nhận reconnect gửi cùng cờ, xác nhận vẫn chỉ lưu một câu trả lời.
- Test Zod, state và panel xác nhận frame cũ vẫn đọc được, gợi ý xuất hiện đúng trường hợp, còn lượt mới đề xuất thu lại và nút xác nhận vẫn dùng được. CI dùng fake hoặc fixture nội bộ.

```sh
make -C api fmt-check vet lint build
(cd api && go test ./internal/pkg/stt/... ./internal/config ./internal/provider ./internal/features/interview/...)
make -C api test-integration
(cd frontend && bun run test tests/unit/features/interview && bun run typecheck)
```

## Ranh giới

- **Luôn** dùng cùng kết quả STT cho transcript và confidence của bản ghi, giữ quy tắc KAN-389 khi ghi bản nháp và dùng kiểm thử không cần Azure trong CI.
- **Hỏi trước** khi chạy Azure thật tốn quota hoặc đổi bộ dữ liệu benchmark đã chốt.
- **Cấm** dùng confidence để tính điểm, quyết định câu hỏi hay đánh giá ứng viên. Cấm đưa điểm gốc, payload Azure, transcript hoặc audio vào log.
- **Ngoài V1** · STT streaming, Voice Live, chọn locale theo phiên, cấu hình qua Admin và đánh dấu từ sai trong transcript.
