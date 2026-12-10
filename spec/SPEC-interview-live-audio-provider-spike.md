# Spike · Gemini Live và Azure cho phòng phỏng vấn RoleCue

**Quyết định** · RoleCue kết hợp Azure Speech hiện tại, STT streaming và Azure Voice Live. Gemini Live được giữ làm tham chiếu kỹ thuật. Benchmark dùng practice, audio-only và dữ liệu thử. Số đo thực nghiệm đang chờ chạy. [Spec KAN-388](SPEC-KAN-388-interview-realism.md)

## Câu hỏi cần trả lời

Ứng viên muốn xin ngắt lời, hỏi lại hoặc ngập ngừng rồi nói tiếp. Spike xác định cách phối hợp ba đường Azure để giảm thời gian đợi transcript, phản hồi của avatar và chuyển sang câu kế, đồng thời giữ đúng câu và khẩu hình. Luồng hiện tại là mốc so sánh.

## So sánh các phương án

| Phương án | RoleCue có thêm gì | Chi phí tích hợp và giới hạn cần kiểm chứng |
| --- | --- | --- |
| **A · Azure Speech hiện tại** | Giữ nhận dạng từng câu, Azure TTS và audio cache. Có thể xử lý nhắc lại nguyên văn, dừng phát chủ động, thu lại, xác nhận bản nháp và khôi phục đúng câu bằng điều khiển phiên của RoleCue. | STT hiện bắt đầu sau khi nhận đủ bản ghi câu trả lời. Bản hiện tại là mốc đo độ trễ, chất lượng nhận dạng và khẩu hình. [Adapter STT](../api/docs/azure-stt.md) · [Luồng WebSocket](../docs/interview-ws-protocol.md) |
| **A1 · Azure Speech với STT streaming** | Có transcript từng phần khi ứng viên đang nói. Giữ đường TTS, giọng và logic phát lại hiện tại. Có thể thử ngắt tự động dựa trên tín hiệu giọng nói trong lúc avatar phát audio. | RoleCue cần bổ sung truyền audio liên tục, xử lý tiếng vọng, quyết định khi nào ngắt playback và phân biệt khoảng nghỉ với hết lượt. Đây là biến thể để đo lợi ích của streaming mà vẫn giữ mô hình điều phối hiện tại. [Azure continuous recognition](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-recognize-speech) |
| **B · Azure Voice Live** | Có luồng nghe/nói hai chiều, phát hiện lúc bắt đầu/kết thúc lượt và hỗ trợ ngắt khi ứng viên nói chen. Với giọng Azure standard hoặc custom phù hợp, có thể lấy viseme kèm offset để điều khiển avatar. | Cần nối WebSocket audio, hủy audio đã đệm, đồng bộ với phần ứng viên thực sự nghe và xác minh tổ hợp model, API version, vùng, giọng. Kiểm thử cách bộ phát hiện lượt xử lý tiếng Anh giọng Việt và từ đệm với đúng cấu hình thử. [Voice Live và turn detection](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-how-to) · [Vùng và model](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/regions?tabs=voice-live) |
| **C · Gemini Live, tham chiếu từ tài liệu** | Có hội thoại audio hai chiều, phản hồi audio từ model, transcript đầu vào/đầu ra nếu bật và tín hiệu ngắt đang nói. | Tích hợp sẽ cần adapter audio, playback theo chunk và xử lý reconnect riêng. Schema Live công khai hiện chưa có viseme ID theo thời gian hoặc 3D blend shapes. [Gemini Live capabilities](https://aistudio.google.com/docs/live-api/capabilities) · [Live API schema](https://aistudio.google.com/api-reference/live#BidiGenerateContentServerContent) |

**Phần Gemini có thể thay thế trong một lượt live.** Một kết nối Gemini có thể nhận mic, trả transcript nháp và sinh audio phản hồi thay cho hai lần gọi riêng tới STT và TTS. Lấy transcript lời Gemini rồi tổng hợp lại bằng Azure TTS để có viseme sẽ thêm một bước xử lý, có thể tăng độ trễ, thêm phí và đổi giọng. [Audio và transcription của Gemini Live](https://aistudio.google.com/docs/live-api/capabilities)

**Quyền quyết định khi nào AI nói.** Azure Voice Live cho tắt tự sinh phản hồi qua `create_response` để RoleCue chọn thời điểm yêu cầu model đáp. Proactive Audio của Gemini có thể tự bỏ qua âm thanh nó xem là ngoài cuộc trò chuyện. Tính năng này luôn bật trên một số model, gồm Gemini 4 Live. [Azure turn detection](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-how-to) · [Gemini Proactive Audio](https://aistudio.google.com/docs/live-api/capabilities#proactive-audio)

## Luồng Azure đã chọn

1. **Đọc câu chính và phát lại.** Azure TTS đọc nội dung RoleCue đã chọn. Cache phục vụ nút **Nhắc lại** và giữ nguyên nội dung câu gốc.
2. **Thu câu trả lời.** Azure Speech streaming hiện transcript trong lúc nói. RoleCue nhận bản đã xác nhận trước khi lưu/chấm. Nếu streaming lỗi, dùng Fast Transcription với bản ghi đầy đủ khi có. Khi thiếu bản ghi, báo ứng viên thu lại đúng câu.
3. **Trao đổi hai chiều.** Voice Live xử lý audio của đoạn hội thoại live, ví dụ xin làm rõ hoặc nói chen khi avatar đang phản hồi. Khi đã làm rõ, RoleCue quay về câu hiện tại. Thử cấu hình cùng giọng TTS nếu tổ hợp model và giọng hỗ trợ, rồi đối chiếu bằng clip.

Mỗi đoạn mic có một đường nhận dạng chính. Fast Transcription chạy dự phòng khi cần và Voice Live nhận audio trong đoạn trao đổi được giao. Khi đổi đường xử lý, RoleCue dừng audio cũ, xóa hàng đợi, dừng khẩu hình của lượt đó và bỏ qua sự kiện đến trễ. Với Voice Live, đối chiếu phần audio đã phát bằng mốc playback và sự kiện cắt lịch sử. RoleCue giữ quyền quyết định câu tiếp theo, nội dung được lưu, thời hạn và chấm điểm. [Azure truncate](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-api-reference-2026-04-10#conversationitemtruncate)

## Viseme và avatar

- **Azure Speech SDK** có thể trả viseme ID và thời điểm tương ứng trong audio. RoleCue chỉ phỏng vấn bằng tiếng Anh nên đo viseme với giọng `en-US`. 3D blend shapes là đầu ra riêng, phụ thuộc hỗ trợ voice/locale. RoleCue đã có đường truyền metadata cho avatar khi dùng SDK. Bản build dùng REST fallback nhận audio. Ghi lại một kết quả TTS mẫu từ môi trường thử để xác định đường đang chạy. [Azure Speech viseme](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-speech-synthesis-viseme) · [Hỗ trợ locale](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support#visemes) · [Cấu hình TTS của RoleCue](../api/internal/provider/tts.go#L13)
- **Azure Voice Live** có thể bật `animation.outputs: ["viseme_id"]` khi dùng giọng Azure standard hoặc custom phù hợp. Sự kiện `response.animation_viseme.delta` trả `viseme_id` và `audio_offset_ms`. Có thể tận dụng bộ ánh xạ viseme của avatar nếu ID và mốc phát audio khớp trong thử nghiệm. Trình phát hiện dùng audio từng lượt, nên cần xác minh việc nhận viseme và audio qua stream vẫn đồng bộ khi đệm, ngắt hoặc phát lại. [Voice Live viseme](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-how-to#viseme) · [Trình phát RoleCue](../frontend/src/features/interview/playback/interviewer-playback.ts#L51)
- **Khi chỉ nhận audio**, RoleCue có wLipSync và có thể lui về chế độ dựa trên biên độ. Đây là đường dự phòng để đo nếu voice Azure đã chọn gặp lỗi viseme. Gemini Live sẽ cần cách ước lượng khẩu hình tương tự vì schema công khai chưa có viseme theo thời gian. [Gemini Live schema](https://aistudio.google.com/api-reference/live#BidiGenerateContentServerContent) · [Khẩu hình trong RoleCue](../frontend/src/components/avatar-viewer/lipsync/interviewer-mouth.ts#L65)

## Cách chạy và tiêu chí

Dùng cùng câu hỏi, kịch bản, avatar và điều kiện mạng để đối chiếu Azure hiện tại, Azure có thêm STT streaming và luồng kết hợp cả ba. Dùng clip chuẩn để lặp lại các lượt giống nhau và kiểm tra thêm bằng mic thật để bắt lỗi echo, ngắt và khoảng nghỉ. Chạy tiếng Anh với nhiều giọng, gồm giọng Việt, có thuật ngữ kỹ thuật. Ghi model, phiên bản API, vùng, giọng, VAD và chế độ playback cùng mỗi lần chạy. Giữ locale `en-US` cho mọi lần đo.

| Kịch bản | Bằng chứng cần lưu |
| --- | --- |
| Xin ngắt khi AI đang nói, kể cả khi còn audio trong hàng đợi | Đo từ lúc ứng viên bắt đầu nói đến khi âm thanh thực sự dừng. Đếm ngắt đúng, ngắt nhầm và audio cũ phát lại. Kiểm tra phản hồi kế tiếp có dựa nhầm vào lời ứng viên chưa nghe hay không. |
| Nghe tiếng vọng từ loa, tiếng ho, “vâng”, “ừm”, hoặc khoảng nghỉ trước khi nói tiếp | Đếm lần nhận sai điểm hết lượt, ngắt nhầm và mất đoạn cuối. Các tín hiệu này không tự xác nhận hay chuyển câu. |
| Xin nhắc lại, xin giải thích hoặc tự sửa câu trả lời | So câu phát lại với bản gốc. Đọc transcript nháp và so với bản chuẩn, báo tỷ lệ lỗi từ theo nhóm ngôn ngữ và lỗi ở thuật ngữ đã đánh dấu. Kiểm tra đúng câu và chỉ lưu một bản sau xác nhận. |
| Hỏi phụ hoặc yêu cầu làm rõ | Đo từ lúc ứng viên nói xong đến khi nghe âm đầu tiên của lời đáp. Với mốc hiện tại dùng nút gửi, ghi thêm thời gian từ nút gửi đến âm đầu tiên và ghi rõ thao tác này khi so với live. Chấm bám đúng ngữ cảnh, rõ ràng, không gợi đáp án. |
| Avatar phát audio bình thường, bị ngắt, rồi phát lại | Ghi video màn hình cùng audio thực phát, đối chiếu chỗ đóng/mở môi và thời điểm trở về nghỉ. Ghi offset viseme theo đồng hồ playback, so với wLipSync/biên độ, và nghe thử độ nhất quán của giọng khi đổi giữa TTS và Voice Live. |
| Mất mạng, chuyển đường nhận dạng hoặc kết nối live hết hạn | Đo thời gian quay lại. Kiểm tra câu hiện tại, bản đã xác nhận, số lượt lưu/chấm và đường Fast Transcription dự phòng. Khi chuyển luồng, audio và transcript đến trễ của đoạn cũ không được phát hay gắn vào đoạn mới. |
| Câu 3 thay đổi theo kết quả hai câu đầu | Đo từ lúc xác nhận câu 2 tới khi hỏi câu 3 hoặc phát lời kết. Ghi riêng thời gian chấm nhanh, chọn câu và bắt đầu playback. Kiểm tra đường dùng câu theo kế hoạch nếu chấm nhanh quá thời gian chờ. [Quy tắc điều chỉnh câu hỏi](SPEC-KAN-388-interview-realism.md#điều-chỉnh-độ-khó-và-dừng-sớm) |

Ghi số lần chạy và kết quả từng lượt. Đo từ lúc bắt đầu nói tới transcript đầu tiên, từ lúc chốt câu tới âm thanh kế tiếp, thời gian ngắt audio và khôi phục. Báo trung vị và p95 khi đủ mẫu. So sánh chi phí trên cùng thời lượng và số lượt theo usage thực đo cùng đơn giá ghi ngày kiểm tra. Ghi riêng TTS cache hit, thời lượng stream, hoạt động Voice Live và số lần Fast Transcription dự phòng.

## Kiểm thử và bàn giao

- **Luôn giữ đúng trạng thái phiên.** Dùng fake provider và audio fixture để xác minh ngắt, lỗi kết nối và sự kiện tới trễ. Trong các ca thử, không được tự chuyển câu, lưu/chấm hai lần, ghi thêm coin/slot hay phát audio của lượt đã hủy.
- **Phạm vi thực nghiệm.** Dùng practice thử với audio mẫu, câu hỏi giả lập và cùng avatar. Xác minh vùng, quyền truy cập model, SDK/TTS đang chạy và loại giọng trước khi đo. Việc rollout, recruitment, camera và lưu hồ sơ ứng viên thuộc quyết định sau spike.
- **Báo cáo kết quả.** Mỗi phương án ghi số đo, clip minh họa ngắt lời và khẩu hình, phần code có thể tái sử dụng, phần cần đổi và các giới hạn đã quan sát. Đánh dấu phần chưa đo nếu môi trường thử chưa có quyền dùng một model hoặc voice.
- **Điều kiện bàn giao.** Báo chênh lệch độ trễ so với luồng hiện tại, tỷ lệ ngắt nhầm, chất lượng khẩu hình và chi phí mỗi phiên. Chốt các đoạn cần mở Voice Live, tổ hợp giọng/model, thời gian chờ trước khi dùng đường dự phòng và mức khẩu hình chấp nhận được từ kết quả đo.

Khi có mã thử nghiệm, chạy các lệnh dự án liên quan tới phần thay đổi. Các phép thử với provider dùng riêng môi trường spike.

```sh
make -C api fmt-check vet test build
make -C api test-integration
(cd frontend && bun run lint && bun run typecheck && bun run test)
(cd frontend && bun run test:e2e)
```
