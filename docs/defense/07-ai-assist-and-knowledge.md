# Tính năng AI hỗ trợ và tài liệu công ty

Nguyên tắc chung để trả lời hội đồng: **AI đề xuất, người quyết định. Văn bản người dùng là dữ liệu, không phải lệnh. Đầu ra của model được kiểm tra trước khi dùng. AI lỗi thì luồng chính vẫn đi tiếp.**

## 1. AI dùng ở đâu

| Chỗ | Làm gì | Khi lỗi |
|---|---|---|
| JD của tin, Role Profile | Đề xuất title, level, requirements | Nhập tay |
| Câu hỏi | Sinh, loại câu trùng, gợi ý đáp án và rubric | Tự viết hoặc lấy từ kho |
| Kiểm tra requirement và câu hỏi | Cảnh báo ngoài phạm vi, tên lạ | Một số kiểm tra cho qua (fail-open), Admin vẫn duyệt |
| Admin AI review | Soát theo Job Posting Policy | Duyệt tay |
| Phỏng vấn | Đọc câu (TTS), nghe (STT), quyết định follow-up | Quá thời gian thì sang câu tiếp; gõ được thay vì nói |
| Chấm điểm | Cho điểm từng tiêu chí | Thử lại tối đa 3 lần |
| Gợi ý tuyển, phân tích video | Tham khảo cho Recruiter | Không có thì quyết định như thường |

## 2. Gợi ý tuyển dụng ("Decide with AI")

**Màn hình:** trang kết quả ứng viên của Recruiter.

**Rules**

- Chỉ Recruiter sở hữu tin, bấm mới chạy.
- Model quyết định trả về xác suất nên tuyển; ngưỡng cấu hình đổi thành `hire` / `no_hire`. Model khác viết tóm tắt và tối đa 4 điểm lý do.
- Model chỉ nhận điểm và nhận xét chấm, **không** nhận tên, email, CV.
- **Không thay đổi trạng thái đơn.** Candidate không bao giờ thấy.
- Tính năng tắt cho tới khi cấu hình nhà cung cấp.

*Hội đồng hỏi: Recruiter cứ bấm theo AI thì sao?* Quyết định vẫn là thao tác riêng, từ chối phải tự ghi lý do. Đây là giảm rủi ro, không loại bỏ được thiên kiến tự động hóa.

## 3. Phân tích video

**Rules**

- Chỉ khi Recruiter yêu cầu, chỉ buổi tuyển dụng đã ghi hình; chạy nền, tối đa 3 lần thử.
- Kết quả là **quan sát** (ví dụ dùng điện thoại, xem giấy, rời khung hình, nhìn đi nơi khác), **không phải kết luận gian lận**, không đổi đơn.
- Mở phân tích cũng ghi audit như mở video.
- Ứng viên đã đồng ý riêng cho việc này ở ô thứ ba.

*Hội đồng hỏi: nhìn đi nơi khác là gian lận?* Không. Hệ thống ghi rõ đó chỉ là thay đổi hướng đầu kéo dài, Recruiter tự xem lại video.

## 4. Tài liệu công ty và hỏi ngược (reverse questions)

**Luồng:** Recruiter tải tài liệu → hệ thống tách đoạn (`processing`) → Recruiter xem lại (`review`) → **Approve** (`active`) → gắn vào tin → cuối buổi, ứng viên hỏi, interviewer trả lời dựa trên tài liệu.

**Rules**

- PDF có chữ, DOCX, Markdown hoặc text; ≤ 5 MB; tối đa 50 tài liệu; tiêu đề ≤ 200 ký tự.
- Chỉ tài liệu **đã duyệt** mới được dùng. Lỗi xử lý thì **Retry**.
- Câu hỏi ≤ 500 ký tự; trả lời tối đa 3 câu, 400 ký tự.
- Ở tuyển dụng, câu trả lời **chỉ được nói** khi trích đúng đoạn đã được cung cấp; nếu không thì dùng câu mặc định. Không bịa chính sách công ty.
- Số câu hỏi mỗi buổi giới hạn (mặc định 2).
- Có nút xem thử câu trả lời trước khi ứng viên hỏi.

*Hội đồng hỏi: đây có phải RAG không?* Có: tách đoạn, truy hồi đoạn liên quan, model chỉ trả lời từ đoạn đó và phải dẫn nguồn, qua cổng kiểm tra trước khi phát ra.

## 5. Kiểm soát chi phí

- Hạn mức thao tác AI mỗi người mỗi ngày.
- Admin xem **AI Costs**: chi phí đã ghi, phân tích theo tính năng, dự báo tháng, ngưỡng cảnh báo, hạn mức miễn phí của nhà cung cấp.
