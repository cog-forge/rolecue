# Spec Azure Foundry cho RoleCue — V1

**Trạng thái** · Đã duyệt để triển khai trên `feature/azure-foundry-llm`. Rollout production dùng cấu hình opt-in. [Routing và cách bật](../api/docs/ai-routing.md#azure-foundry-rollout)

## Mục tiêu

Ưu tiên Azure Foundry cho các tác vụ cần đầu ra ổn định, dùng GPT-5.4 Mini để sinh nội dung và GPT-5.4 để chấm theo rubric. Khi Azure gặp giới hạn, timeout, lỗi dịch vụ hoặc trả dữ liệu bị validator từ chối, RoleCue tiếp tục theo chuỗi dự phòng của tác vụ.

## Routing đích

| Tác vụ | Route | Provider và model chính | Fallback theo thứ tự | Thời gian của route |
|---|---|---|---|---|
| Trích xuất và phân loại yêu cầu JD | `jd_extraction` | Azure Foundry · `gpt-5.4-mini` | Groq `openai/gpt-oss-120b` → Cloudflare `@cf/openai/gpt-oss-120b` → Gemini `gemini-3.1-flash-lite` | 30 giây |
| Sinh chủ đề roadmap | `question_bank` | Azure Foundry · `gpt-5.4-mini` | Groq `openai/gpt-oss-120b` → Cloudflare `@cf/openai/gpt-oss-120b` → Gemini `gemini-3.1-flash-lite` | 90 giây cho đề xuất và các lượt gọi lại |
| Sinh ngân hàng câu hỏi | `question_bank` | Azure Foundry · `gpt-5.4-mini` | Groq `openai/gpt-oss-120b` → Cloudflare `@cf/openai/gpt-oss-120b` → Gemini `gemini-3.1-flash-lite` | 90 giây cho toàn bộ batch và các lượt gọi lại |
| Chấm từng câu theo rubric | `evaluation` | Azure Foundry · `gpt-5.4` | Groq `openai/gpt-oss-120b` → Cloudflare `@cf/openai/gpt-oss-120b` → Gemini `gemini-3.1-flash-lite` | 30 giây cho mỗi lượt chạy chuỗi chấm một câu, trong deadline evaluation hiện có |
| Quyết định có hỏi tiếp | `follow_up_decision` | Clef `clef-flash` | Khi Clef lỗi, route `follow_up` quyết định và soạn câu | Dùng chung deadline live 5 giây |
| Soạn câu hỏi follow-up | `follow_up` | Groq `openai/gpt-oss-20b` | Gemini `gemini-3.1-flash-lite` → Cloudflare `@cf/openai/gpt-oss-20b` | Dùng phần còn lại của deadline live 5 giây |
| Chuyển giọng nói thành văn bản | STT | Azure Speech `koreacentral` | Route STT hiện có một provider | 30 giây |

`gpt-5.4-mini` và `gpt-5.4` là tên deployment đã xác nhận trong Foundry. Cả hai trả JSON qua Chat Completions với token xác thực Bearer, `response_format: json_object`, `max_completion_tokens` và `reasoning_effort: low`. Các model fallback dựa trên mặc định của `TaskLLM` và cấu hình production trong repo.

## Tích hợp theo pattern hiện có

- Thêm provider `azure_foundry` theo `AIConfig`, `bindAI`, `validateAI`, `TaskLLM` và `NewChatModel`. Cấu hình deployment theo `AI_<TASK>_MODEL` và fallback theo cú pháp hiện có. Dùng một cặp `AZURE_FOUNDRY_ENDPOINT` và `AZURE_FOUNDRY_API_KEY` vì hai deployment cùng resource. Azure Speech dùng credential riêng.
- Lưu endpoint đầy đủ đến `/openai/v1/responses` như Foundry cung cấp. Chuẩn hóa URL về base `/openai/v1` rồi dùng adapter Eino OpenAI-compatible hiện có để gọi Chat Completions. [Endpoint và xác thực Foundry](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/model-router-apis) · [REST Chat Completions](https://learn.microsoft.com/en-us/azure/foundry/openai/latest)
- Dùng `Run`, `TaskAdapter`, validators, batch sizing, log `llm.task_attempt` và retry/cooldown hiện có. Cooldown dùng cặp provider và deployment trong từng process. Giữ `MaxRetries` của route hiện tại. Với 4 entry khả dụng, lượt đầu của route 30 giây có khoảng 7,5 giây. Đo thời gian hoàn tất một lượt chuyển đổi JSON, gồm cả validation.
- Dùng mô hình ghi đè per-task hiện có để bật thử ở môi trường được phép. Chỉ chuyển cấu hình production sau khi kiểm tra chất lượng đầu ra, timeout và quota của cả hai deployment.

## Cấu trúc và quy ước

Go 1.27.4, Eino và Viper theo `api/go.mod`. Cấu hình ở `api/internal/config`, adapter và routing ở `api/internal/pkg/ai`, prompt và validator ở các package feature hiện có. Test Go đặt bên cạnh package và smoke test dùng tag `ai_live`. Khi bổ sung provider, follow pattern trong `fillProvider` để chọn key và host cho từng entry.

```go
f := base
f.Provider, f.Model, f.BaseURL, f.APIKey = provider, model, "", ""
```

## Kiểm chứng

- Focused tests `cd api && go test ./internal/config ./internal/pkg/ai`
- Kiểm tra backend `make -C api fmt-check vet test build`. Lint `make -C api lint`
- Dev local `make dev-api`
- Smoke test `cd api && AI_LIVE_AZURE_FOUNDRY=1 go test -tags ai_live ./internal/pkg/ai -run '^TestLiveTasks$/^azure_foundry$' -count=1 -v` sau khi nạp biến môi trường local. Đặt `AI_LIVE_NO_FALLBACK=1` để đo riêng Azure.
- Kiểm tra roadmap, ngân hàng 50 câu và một buổi chấm nhiều câu bằng dữ liệu mẫu. So coverage và bằng chứng của GPT-5.4 với điểm đã được người chấm. Ghi nhận output qua validator trong lượt đầu, latency, fallback, token và số lỗi theo route. Với mẫu nhỏ, báo từng lượt và median. Chỉ diễn giải p95 khi đủ mẫu.

## Tiêu chí hoàn thành

1. Hai deployment sinh JSON qua đường API mà RoleCue sử dụng. Client đưa đúng deployment vào `model` và giữ các giới hạn token hiện có.
2. Khi bật Azure, các route chạy đúng bảng. Test chứng minh chuỗi chuyển sang Groq khi Azure trả `429`, timeout hoặc output lỗi và chỉ dùng thời gian còn lại. Bộ kiểm tra hiện có vẫn xử lý lỗi theo từng tác vụ.
3. Luồng roadmap, bank, grading và follow-up chạy qua các entry point hiện có. Mẫu chấm có kết quả đối chiếu với rubric để quyết định rollout.

## Phạm vi thực hiện

- Luôn dùng cấu hình và cơ chế secrets hiện có, chỉ log metadata đã lọc. File `.env.example` dùng giá trị trống hoặc placeholder.
- Việc thay đổi production, chạy benchmark có phí hoặc cài dependency mới thuộc lượt triển khai sau khi chủ dự án duyệt.
- Ngoài phạm vi V1 gồm đổi thuật toán chia timeout, chọn model động, thêm LLM provider khác, thay đổi API public, UI, STT hoặc rubric.

## Điều kiện rollout

- Review tỷ lệ qua validator, chất lượng chấm và thời gian phản hồi trước khi bật production. Dữ liệu kiểm chứng hiện tại là mẫu giả lập, cần tiếp tục đo trên staging.
- Sau khi có quyết định rollout, đưa credential vào SOPS/SSM và đặt Terraform `azure_foundry_endpoint`. [Các bước vận hành](../api/docs/ai-routing.md#azure-foundry-rollout)

## Kết quả kiểm chứng

| Kiểm chứng | Kết quả trên fixture |
|---|---|
| Trích xuất JD bằng Mini | Qua validator sau 2,62 giây, một lượt Azure |
| Roadmap và ngân hàng 50 câu | Lượt cuối qua validator sau 82,74 giây với năm lượt fallback. Các lượt trước có lần chạm deadline 90 giây khi nhiều batch bị từ chối vì quota topic hoặc câu gần trùng. |
| Chấm bằng GPT-5.4 | Khớp 8/8 điểm tham chiếu, 18,80 giây cho các lượt tuần tự, 9.447 token tổng, không dùng fallback. Groq khớp 8/8 khi giãn cách mỗi lượt 12 giây. |
| Runtime local | `/health` trả HTTP 200 khi chọn ba route Azure qua Compose. |

Đây là kết quả trên fixture. Giữ rollout production opt-in để review thêm tỷ lệ hoàn tất của ngân hàng câu hỏi trong 90 giây.
