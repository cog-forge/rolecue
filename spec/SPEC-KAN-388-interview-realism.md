# KAN-388 · Luồng phỏng vấn thực tế với Azure

**Trạng thái** · Đã chốt kết hợp Azure Speech hiện tại, chữ tạm của trình duyệt (Web Speech) và Azure Voice Live cho V1 audio. Sau V1, KAN-388 sẽ mở rộng sang webcam, chia sẻ màn hình và phân tích sự kiện video trong phiên. Quy tắc điều chỉnh độ khó và dừng sớm là đề xuất để review. [Jira KAN-388](https://sp26-sep490.atlassian.net/browse/KAN-388) · [Khảo sát tình huống và sản phẩm](../docs/KAN-388-interview-scout.md)

**Ngôn ngữ phỏng vấn** · Chỉ tiếng Anh, không hỗ trợ phỏng vấn tiếng Việt (quyết định 10/12/2026).

## Mục tiêu

Ứng viên có thể xử lý các tình huống thường gặp trong một buổi phỏng vấn thật, từ xin nhắc lại, ngập ngừng và tự sửa lời đến mất mạng hoặc xin bỏ qua. Hệ thống phản hồi rõ ràng, biết ứng viên đang ở câu nào và ghi đúng phần câu trả lời được chốt. Phạm vi được nghiệm thu bằng các tình huống bên dưới.

Azure xử lý nhận dạng và tổng hợp giọng nói. RoleCue quyết định câu nào đang mở, nội dung nào được phát lại, bản trả lời nào được lưu, khi nào chuyển câu, áp dụng deadline và tính điểm/coin/slot. Practice có thể linh hoạt hơn khi diễn giải câu hỏi. Recruitment diễn giải trong phạm vi nội dung được duyệt và giữ cùng tiêu chí đánh giá. [Luồng WebSocket hiện tại](../docs/interview-ws-protocol.md) · [Hướng dẫn hỏi làm rõ trong phỏng vấn có cấu trúc](https://www.canada.ca/en/public-service-commission/services/public-service-hiring-guides/appointment-processes-how-conduct-interviews.html)

## Theo dõi theo tính năng

Review theo từng dòng, dựa trên kịch bản nghiệm thu của cả tính năng. Cột **Trạng thái trong spec** ghi mức độ đã chốt về phạm vi và hành vi. Cập nhật dòng khi tính năng được chốt hoặc có kết quả nghiệm thu.

| Tính năng | Phạm vi và trạng thái trong spec | Kịch bản nghiệm thu | Còn cần chốt |
| --- | --- | --- | --- |
| **Kiểm soát câu trả lời** | V1 audio. Đã có tiêu chí nghiệm thu. | Ứng viên xin nghe lại, thấy chỗ STT nghe sai, thu lại rồi mất mạng. Khi quay lại, họ vẫn ở đúng câu hoặc thấy bản đã được nhận. Hệ thống chỉ lưu và chấm một bản đã xác nhận. | Đã chốt 10/12: xem nháp rồi xác nhận, thu lại hoặc bổ sung, tối đa 2 lần thu thêm mỗi câu, hết giờ thì lưu bản nháp mới nhất ([Spec KAN-389](SPEC-KAN-389-confirm-answer.md)). Còn lại: ngưỡng confidence. [KAN-390](https://sp26-sep490.atlassian.net/browse/KAN-390) |
| **Hội thoại và ngắt lời bằng giọng** | V1 audio. Đã chọn hướng Azure. Cần đo trong practice. | Ứng viên có thể nói chen để xin làm rõ, ngập ngừng rồi nói tiếp, và hỏi ngược cuối phiên khi chế độ cho phép. RoleCue giữ đúng lượt trong lúc dừng hoặc chuyển audio. | Đo độ trễ, ngắt nhầm, nhận dạng tiếng Anh giọng Việt và độ khớp khẩu hình. Chốt phạm vi làm rõ câu hỏi trong recruitment. [Spike Azure](SPEC-interview-live-audio-provider-spike.md) |
| **Điều chỉnh độ khó câu hỏi** | Thử trong practice trước. Quy tắc là bản đề xuất. | Sau hai câu đã chốt, RoleCue chọn câu ba khó hơn, dễ hơn hoặc giữ mức theo rubric và năng lực đã lên kế hoạch. Câu theo kế hoạch sẵn sàng khi thiếu biến thể phù hợp hoặc hết thời gian chờ. | Chốt ngưỡng điểm, biến thể hợp lệ và thời gian tối đa từ lúc xác nhận tới lúc nghe câu tiếp theo. Lấy Postgres làm mốc đo lợi ích của RAG. [KAN-393](https://sp26-sep490.atlassian.net/browse/KAN-393) · [KAN-394](https://sp26-sep490.atlassian.net/browse/KAN-394) |
| **Kết thúc phiên và báo cáo** | Thử dừng sớm trong practice trước. Chính sách dừng sớm cần chốt. | Phiên được cấu hình dừng sớm kết thúc đúng lý do. Báo cáo phân biệt câu đã chấm, bỏ qua, hết giờ và chưa hỏi, ví dụ đã hỏi 2 trong 4 câu dự kiến. | Chốt số câu và độ phủ rubric tối thiểu, ngưỡng dừng, ưu tiên xử lý khi trùng deadline và chính sách recruitment. [KAN-391](https://sp26-sep490.atlassian.net/browse/KAN-391) · [KAN-392](https://sp26-sep490.atlassian.net/browse/KAN-392) · [KAN-395](https://sp26-sep490.atlassian.net/browse/KAN-395) |
| **Trình bày system design qua webcam hoặc màn hình chia sẻ** | Bắt buộc sau V1. Nghiệm thu practice trước. | Ứng viên trình bày sơ đồ từ cửa sổ đã chọn hoặc webcam. Avatar hỏi về một quyết định thiết kế nhìn thấy trên sơ đồ. Khi mất hình, phiên tiếp tục bằng audio. | Chọn kịch bản và mốc phản hồi cho demo system design đầu tiên. |
| **Live coding** | Mở rộng sau V1. Thử chia sẻ cửa sổ IDE trước, sau đó đánh giá editor trong RoleCue. | Avatar hỏi về đoạn code đang hiển thị. Nếu có editor tích hợp, AI dùng mã nguồn và kết quả chạy để hỏi về thay đổi hoặc test case cụ thể. | Chọn bài mẫu và dữ liệu cần đưa vào câu hỏi. Chốt ngôn ngữ và cách chạy test nếu triển khai editor. |
| **Nhắc nhở trong phiên và ghi nhận sự kiện recruitment** | Bắt buộc sau V1. RoleCue điều phối lời nhắc. Recruiter xem lại sự kiện kèm ngữ cảnh. | Avatar nhắc trung tính khi mất tín hiệu chia sẻ. Recruiter thấy sự kiện cần xem lại và mở đúng mốc trong bản ghi được phép xem. Điểm năng lực lấy từ phần trả lời đã chấm theo rubric. | Chốt loại sự kiện được nhắc trực tiếp, loại cần review, ngưỡng báo nhầm và bỏ sót, quyền xem và thời gian lưu. |

## Hành vi cần nghiệm thu

| Tình huống | Hành vi RoleCue | Điều kiện đạt |
| --- | --- | --- |
| Mở đầu và chuyển chủ đề | Giữ lời chào và nút sẵn sàng. Khi đổi chủ đề, có câu dẫn ngắn trước câu hỏi tiếp theo. | Lời chào và câu dẫn không được tính là câu hỏi hoặc câu trả lời. |
| Nghe không rõ, xin nhắc lại | Nút **Nhắc lại** phát nguyên câu hiện tại. Azure TTS đọc một câu dẫn cố định rồi nguyên văn câu hỏi; TTS lỗi thì phát lại audio đang có, không có thì hiển thị văn bản. | Phát hai lần vẫn cùng câu, cùng nội dung và không ghi thêm câu trả lời, coin hay slot. |
| Hiểu không rõ, xin giải thích | Tách **Làm rõ** khỏi **Nhắc lại**. Practice có thể diễn đạt lại. Recruitment dùng cách giải thích đã duyệt hoặc hiện lại câu gốc. | Câu hỏi và tiêu chí chấm vẫn nhận diện được. Câu giải thích không đưa gợi ý đáp án. |
| Suy nghĩ, ngập ngừng và nói tiếp | Giữ lượt mở khi ứng viên xin thêm thời gian. Nếu im lặng kéo dài, nhắc trung tính một lần theo chính sách phiên. | Im lặng, tiếng “ừm” hay một nhịp ngắt không tự lưu câu trả lời hoặc chuyển đề. Deadline recruitment vẫn do server quyết định. |
| Mic mute, mất thiết bị hoặc có tiếng nền | Hiện trạng thái mic và hướng dẫn bật lại, đổi thiết bị hoặc thu lại. Với chế độ đã cho phép nhập chữ, giữ đường gửi bằng chữ hiện có. | Tình huống kỹ thuật không bị tính là câu trả lời kém. Khi mic hoạt động lại, ứng viên thấy đúng câu cần trả lời. |
| STT nghe sai, người dùng tự sửa hoặc bổ sung | Audio trả về **transcript nháp**. Ứng viên xác nhận, thu lại hoặc bổ sung ở cùng câu ([Spec KAN-389](SPEC-KAN-389-confirm-answer.md)). Confidence thấp có thể gợi ý thu lại. | Chỉ một bản cuối đi vào lưu/chấm. Confidence dùng cho gợi ý kỹ thuật; điểm năng lực đến từ rubric. |
| Muốn nói chen hoặc yêu cầu dừng phát | Có thao tác chủ động **Dừng phát** hoặc **Nhắc lại** ngay khi AI đang nói. Khả năng ngắt bằng giọng là tiêu chí riêng của spike. | Audio đang phát dừng đúng lúc. Tiếng ho, tiếng vọng và tiếng “vâng” ngắn không tự xác nhận câu hay làm tiến phiên. |
| Trả lời mơ hồ, lạc đề hoặc muốn nói thêm | Hỏi phụ trung tính về phần bằng chứng còn thiếu, giữ giới hạn hiện hành. Cho bổ sung trước khi xác nhận. | Follow-up gắn cùng câu core và không gợi ý tốt hơn cho một ứng viên so với ứng viên khác. |
| Không biết hoặc muốn bỏ qua | Có thao tác bỏ qua xác nhận rõ. Ghi nhận lý do theo policy của phiên. | Báo cáo phân biệt bỏ qua, lỗi STT và hết giờ. Điều kiện dừng theo năng lực thuộc KAN-391/392. |
| Rớt mạng khi đang thu, gửi hoặc sau xác nhận | Khi quay lại, hiện câu đang mở và báo đã nhận câu trả lời hay cần thu lại. Giữ và phát lại đúng follow-up đang mở, kể cả khi API khởi động lại (KAN-409). | Gửi lại cùng bản xác nhận không lưu trùng. Bản nháp không bị gắn vào câu khác dù số thứ tự trùng. |
| Hết giờ hoặc kết thúc sớm | Hiện lý do kết thúc và phần đã ghi nhận. Gửi lời kết phù hợp với tình trạng phiên. | Sau khi server kết thúc, UI và báo cáo đều hiển thị đúng số câu thực tế. Câu chưa hỏi không bị tính như câu trả lời sai. |
| Ứng viên hỏi ngược cuối phiên | Practice có lượt hỏi ngược ngắn. Recruitment trả lời từ thông tin đã duyệt hoặc hướng dẫn liên hệ recruiter. | Lượt hỏi ngược không tham gia chấm. Hệ thống không tự thêm cam kết về kết quả tuyển dụng, lương hoặc lịch hẹn. |

## Vai trò của dịch vụ Azure

- **Azure Speech hiện tại.** Azure TTS và cache phát câu hỏi gốc, lời dẫn cố định và nội dung nhắc lại. Fast Transcription xử lý bản ghi theo câu và là đường nhận dạng duy nhất tạo bản nháp để xác nhận, lưu và chấm. Adapter gửi cố định `en-US`. Benchmark đo `en-US` với nhiều giọng, gồm giọng Việt, có nhiễu và thuật ngữ kỹ thuật. [Azure STT hiện tại](../api/docs/azure-stt.md) · [Azure Fast Transcription](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/fast-transcription-create)
- **Chữ tạm khi đang nói (Web Speech của trình duyệt, KAN-418).** Trong lượt trả lời bằng giọng, trình duyệt hiện chữ từng phần để ứng viên thấy hệ thống đang nghe. Chữ này chỉ để xem: không gửi lên server, không lưu, không chấm, và được thay bằng bản nháp của Fast Transcription khi bản nháp về. Trình duyệt không hỗ trợ thì ẩn, phiên vẫn chạy như cũ. Chrome gửi audio của phần chữ tạm sang dịch vụ nhận dạng của Google; phần công bố ghi âm nói rõ điều này. RoleCue chốt lượt theo hành động ứng viên và chính sách phiên.
- **Vì sao không dùng Azure Speech real-time (quyết định 14/12/2026).** Benchmark KAN-417 (run `2026-12-14-japaneast-01`, chỉ mang tính tham khảo): với câu trả lời 2–5 s, real-time không nhanh hơn rõ (1304 ms so với 1400 ms, gate cần ≤70%); bản cuối kém hơn Fast Transcription khoảng 7 điểm WER trên nhóm giọng Việt cùng đầu vào, sót 3/10 thuật ngữ kỹ thuật; chi phí mỗi phiên 0.151 USD so với 0.071 USD; production phải build cgo hoặc viết giao thức WebSocket riêng. Phần lợi duy nhất là chữ hiện khi nói và chờ ít hơn với câu dài; câu demo khoảng 30 s nên Web Speech đủ cho phần chữ mà giữ nguyên chi phí và độ chính xác. [Báo cáo benchmark](../docs/benchmarks/voice/2026-12-14-japaneast-01/report.md)
- **Azure Voice Live.** Dùng cho đoạn trao đổi tự nhiên, chẳng hạn ứng viên nói chen để xin làm rõ hoặc cần phản hồi ngắn khi hai bên đang nói qua lại. Đo trong practice trước để xác minh ngắt lời, độ trễ, tiếng Anh giọng Việt, reconnect và viseme với đúng tổ hợp vùng, model và giọng. Đã làm ở KAN-419 (15/12/2026): Voice Live chỉ nghe khi người phỏng vấn đang nói, câu chen thành `repeat` hoặc `clarify` kèm lời ứng viên, chỉ practice, Admin bật. [SPEC-KAN-419](SPEC-KAN-419-voice-live.md) · [Azure Voice Live](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live) · [Turn detection và viseme](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-how-to)

RoleCue chọn một đường nhận dạng chính cho mỗi đoạn mic và giữ một nguồn audio phát tại một thời điểm. Khi chuyển từ đoạn trao đổi Voice Live về câu trả lời có cấu trúc, dừng luồng phát cũ và gắn bản nháp mới vào câu đang mở. Đo trải nghiệm từ lúc người dùng nói đến lúc UI hoặc avatar phản hồi, gồm cả thời gian đợi quyết định câu kế. [Quyết định và cách benchmark đường giọng nói](SPEC-interview-live-audio-provider-spike.md)

## Điều chỉnh độ khó và dừng sớm

Ví dụ phiên có bốn câu chính (core). Sau khi ứng viên chốt câu 1 và 2, RoleCue lấy kết quả chấm nhanh theo rubric và phần bổ sung đã chốt nếu có. Dùng nội dung câu trả lời để xác định mức đạt. Ứng viên ngập ngừng nhưng trình bày đúng vẫn có thể đạt cao. Tiếng “ừm”, tốc độ nói, khoảng im lặng và độ tin cậy STT dùng để hỗ trợ giao tiếp, ví dụ chờ thêm, xin làm rõ hoặc mời thu lại.

| Kết quả sau câu 1 và 2 | Hành vi đề xuất cho câu 3 |
| --- | --- |
| Cả hai đạt ngưỡng cao, đủ bằng chứng theo rubric | Chọn biến thể khó hơn cho năng lực dự kiến ở câu 3 nếu bộ câu hỏi có biến thể phù hợp. Ví dụ, từ mô tả cách thiết kế sang giải thích đánh đổi khi có thêm ràng buộc. |
| Cả hai dưới ngưỡng, đã có bằng chứng sau cơ hội làm rõ | Mặc định đề xuất hỏi dễ hơn trong practice để người dùng có cơ hội trình bày kiến thức nền. Phiên chỉ dừng sau câu 2 nếu chế độ dừng sớm đã bật, đủ số câu tối thiểu, đủ độ phủ năng lực bắt buộc và đạt ngưỡng dừng riêng. |
| Kết quả trái chiều, thiếu bằng chứng, STT có lỗi hoặc chấm nhanh chưa xong trong thời gian cho phép | Giữ câu 3 theo kế hoạch. Nếu vẫn ở lượt cũ và cần làm rõ transcript, cho thu lại hoặc xác nhận trước khi chấm. |

Biến thể ở câu 3 giữ năng lực đã lên kế hoạch và có rubric phù hợp với mức độ khó. Khi không có biến thể hợp lệ, dùng câu đã định trước. Phiên practice thử chính sách này trước. Recruitment cần phê duyệt quy tắc chọn câu và dừng sớm, có câu hỏi tương đương theo năng lực và chứng minh các ứng viên có cơ hội thể hiện tương đương trước khi bật.

Server lưu câu đã chọn và lý do đổi độ khó hoặc dừng. Kết quả chấm nhanh tới muộn không thay đổi câu đã phát sau reconnect hay retry. Nếu dừng sau câu 2, avatar khép lại trung tính. UI và báo cáo ghi rõ phiên kết thúc sớm sau **2 trong 4 câu dự kiến** và chấm phần đã trả lời. Câu 3 và 4 được ghi là chưa hỏi. [Luồng chuyển lượt hiện tại](../api/internal/features/interview/runtime/engine.go#L675)

### Chọn câu tiếp theo bằng Postgres và thử RAG

RoleCue dùng điểm và bằng chứng theo rubric để quyết định tăng, giảm hoặc giữ độ khó. Phương án đầu tiên là lọc ngân hàng câu hỏi trong Postgres theo năng lực dự kiến, độ khó vừa chọn và rubric phù hợp. Chọn trong các câu hợp lệ của phiên và chưa được hỏi. Nếu thiếu biến thể hợp lệ hoặc hết thời gian quyết định, dùng câu theo kế hoạch.

Khi kho đã có nhiều biến thể cùng mức, thử tìm kiếm theo ngữ nghĩa trong tập câu hợp lệ dựa trên chi tiết của câu trả lời đã chốt. Có thể đưa câu hỏi mẫu đã truy xuất vào ngữ cảnh cho model để đề xuất cách hỏi sâu hoặc câu phụ trong practice. Ở recruitment, phát câu đã duyệt theo chính sách của phiên. Ví dụ, ứng viên đã đạt mức cao và nhắc đến retry khi nói về queue. Bước tìm kiếm ưu tiên câu hỏi khó về xử lý job trùng ngay cả khi ngân hàng dùng từ “idempotency”. [Microsoft Learn về RAG](https://learn.microsoft.com/en-us/azure/foundry/concepts/retrieval-augmented-generation)

So sánh hai phương án trên cùng dữ liệu mẫu. Đo câu chọn được có sát nội dung vừa trả lời hay không, có đúng năng lực và mức độ khó hay không, và độ trễ từ lúc xác nhận câu trả lời đến lúc nghe câu tiếp theo. Chỉ bổ sung RAG khi câu hỏi sát ngữ cảnh hơn và thời gian chờ nằm trong mức đã chốt.

## Mở rộng bắt buộc sau V1 · Webcam và chia sẻ màn hình

RoleCue sẽ dùng hình ảnh trong hai tình huống. Trong bài thực hành, AI có thể nhìn phần ứng viên đang trình bày và hỏi tiếp theo nội dung nhìn thấy. Trong recruitment, RoleCue có thể phát hiện sự kiện quan sát được trong phiên và gắn mốc để recruiter xem lại. Mỗi luồng có mục đích và quyền truy cập riêng.

| Tình huống | Hành vi cần nghiệm thu |
| --- | --- |
| System design qua webcam hoặc chia sẻ bảng vẽ, slide | Ứng viên chủ động chọn nguồn hình và thấy chỉ báo đang chia sẻ. AI có thể phản hồi khi được yêu cầu hoặc hỏi tiếp tại mốc đã định trong bài. Ví dụ, avatar hỏi vì sao ứng viên vừa đặt một hàng đợi giữa hai dịch vụ. Nếu ảnh mờ, quá cũ hoặc nguồn hình đã ngắt, AI xin mô tả bằng lời. |
| Live coding qua cửa sổ IDE | AI hỏi về đoạn code đọc được trong cửa sổ ứng viên đã chọn. Khi code nằm ngoài khung hình hoặc quá nhỏ, AI đề nghị ứng viên cuộn đến đoạn cần xem hoặc giải thích bằng lời. |
| Live coding trong editor RoleCue | Khi triển khai editor, chuyển mã nguồn và kết quả biên dịch hoặc test của cùng lần chạy vào ngữ cảnh hỏi đáp. Ví dụ, khi một test thất bại, AI hỏi ứng viên giải thích case đó và cách kiểm tra giả thuyết sửa lỗi. |
| Mất webcam hoặc ngắt chia sẻ giữa câu | UI báo nguồn hình đã ngắt. Với tín hiệu rõ ràng và còn hiệu lực, RoleCue có thể cho avatar nói một lời nhắc đã định sẵn, ví dụ “Mình vừa mất tín hiệu chia sẻ màn hình. Bạn bật lại giúp mình nhé.” Khi phù hợp, đợi ứng viên ngừng nói, nhắc một lần cho mỗi sự kiện và bỏ lời nhắc đang chờ nếu nguồn hình đã khôi phục. RoleCue giữ câu đang mở, các câu trả lời đã chốt và đường audio. |
| Sự kiện hình ảnh cần kiểm tra trong phiên recruitment | Với tín hiệu cần ngữ cảnh, ví dụ có thể có thêm người trong khung hình, RoleCue ghi loại sự kiện, mốc thời gian và đoạn liên quan khi có bản ghi được phép xem. Recruiter xem ngữ cảnh và quyết định có vi phạm hay không. Điểm năng lực lấy từ rubric và phần trả lời đã chốt. |

Tiếp tục theo hướng Azure. Thử lấy mẫu khung hình webcam hoặc cửa sổ người dùng đã chọn, gửi cho model Azure hỗ trợ ảnh, và để RoleCue chọn thời điểm yêu cầu phản hồi. Tận dụng luồng phân tích bản ghi recruitment bằng Azure Content Understanding để đối chiếu sự kiện sau phiên. Kiểm chứng riêng độ trễ, độ chính xác và khả năng gắn mốc khi quan sát trong phiên. [Azure camera context](https://learn.microsoft.com/en-us/azure/foundry/agents/how-to/send-image-input-voice-agent#add-camera-context) · [RoleCue Content Understanding](../api/internal/provider/video_analysis.go#L21) · [Luồng recruiter xem sự kiện](../api/internal/handler/video_analysis_handler.go#L25)

Nghiệm thu phản hồi theo webcam và cửa sổ chia sẻ trong practice trước. Demo đề xuất là chia sẻ sơ đồ system design rồi nghe avatar hỏi đúng một quyết định vừa trình bày. Với recruitment, thử ngắt và khôi phục nguồn hình, ánh sáng yếu, người đi ngang, ứng viên nhìn sang màn hình khác và reconnect. Đo sự kiện báo nhầm, sự kiện bỏ sót, thời gian đến lúc ghi nhận hoặc phát lời nhắc, và độ khớp mốc phát lại. Chốt cách thông báo cho ứng viên, quyền xem và thời gian lưu hình ảnh trước khi bật.

## Cấu trúc, quy ước và kiểm thử

Backend dùng Go, Gin và PostgreSQL. Điều khiển lượt nằm trong `api/internal/features/interview/runtime`; adapter giọng nói nằm trong `api/internal/pkg/stt` và `api/internal/pkg/tts`. UI dùng Next.js và React, với room, recorder và playback trong `frontend/src/features/interview`. Luồng WebSocket ghi trong [docs/interview-ws-protocol.md](../docs/interview-ws-protocol.md).

Giữ trạng thái hợp lệ và kiểm tra quyền lưu câu trả lời ở backend, theo nguyên tắc đoạn guard hiện tại. Hành động phát lại, xin thêm thời gian và xác nhận bản nháp có danh tính lượt rõ ràng. [Guard trạng thái](../api/internal/features/interview/runtime/engine.go#L511)

```go
if c.state != StateListening {
    c.sendError(id, CodeInvalidState, "answers are accepted only while listening", false, false)
    return false
}
```

- **Unit test** với fake STT/TTS cho chuyển trạng thái, silence, retry, transcript nháp và rule chỉ chốt một lần.
- **Integration test** qua WebSocket và Postgres cho rớt mạng trước/sau xác nhận, nhầm danh tính lượt, deadline tạo đồng thời và giữ đúng coin/slot.
- **E2E** cho nút nhắc lại, thu lại, xác nhận, trạng thái lỗi mic và màn kết thúc. Dùng audio fixture để kiểm tra tất định.
- **Fixture điều chỉnh độ khó.** Kiểm tra hai câu đạt cao, hai câu dưới ngưỡng khi dừng sớm bật/tắt, kết quả trái chiều, bài nói ngập ngừng nhưng nội dung tốt, bài nói trôi chảy nhưng sai nội dung, kết quả chấm đến muộn và reconnect sau khi đã chốt câu 3.
- **Kiểm chứng giọng thật** bằng clip tổng hợp hoặc mẫu được đồng ý sử dụng. Báo WER, độ tin cậy STT và số lần gợi ý thu lại sai theo locale, tiếng nền và thuật ngữ kỹ thuật. Dùng benchmark để chốt cách phối hợp ba đường Azure.

```sh
make dev
make -C api fmt-check vet test build
make -C api test-integration
(cd frontend && bun run lint && bun run typecheck && bun run test)
(cd frontend && bun run test:e2e)
```

## Ranh giới chung

RoleCue giữ quyền điều phối phiên, áp dụng deadline và chấm theo rubric. Dùng fixture trong CI để xác nhận chỉ câu trả lời đã chốt mới đi vào chấm điểm. Dùng kết quả spike audio-only trong practice để chốt thứ tự đưa chữ tạm khi đang nói (KAN-418) và Voice Live (KAN-419) vào V1.
