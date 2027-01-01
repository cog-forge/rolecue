# Tài khoản, quản trị và quyền riêng tư

## 1. Đăng ký và đăng nhập

**Màn hình:** `/register`, `/login`, `/forgot-password`, `/reset-password`, `/two-factor`; `/settings` (Account Security).

**Rules**

- Bắt buộc **xác minh email**.
- Mật khẩu ≥ 8 ký tự, có **cả chữ và số**.
- Đổi hoặc đặt lại mật khẩu thì các phiên khác bị thu hồi.
- Giới hạn thử: đăng nhập 5 lần/phút; quên mật khẩu 3 lần/phút; mã 2FA 5 lần/phút.
- 2FA dùng ứng dụng authenticator (TOTP 6 số) và backup code.
- Đăng nhập email, Google/GitHub nếu cấu hình.
- Phiên lưu ở server, cookie `httpOnly`; xem và đăng xuất từng phiên tại Settings.

**Kiến trúc cần nói được:** Better Auth (chạy riêng) quản lý người dùng và phiên. API Go **không dùng JWT**: mỗi request, API hỏi dịch vụ auth phiên có hợp lệ không, rồi đọc vai và trạng thái khóa từ database.

*Hội đồng hỏi: vì sao không JWT?* Thu hồi tức thì: khóa tài khoản hay đăng xuất có hiệu lực ngay, không phải chờ token hết hạn. Đổi lại mỗi request tốn thêm một lần kiểm tra.

## 2. Phân quyền

- Vai được kiểm ở **server**; giao diện chỉ ẩn để cho gọn.
- Dữ liệu của người khác trả về **404**, không phải 403, để không lộ là nó tồn tại.
- Request thay đổi dữ liệu phải đến từ origin tin cậy.
- ID người dùng lấy từ phiên, không nhận từ request.

## 3. Admin

| Màn hình | Làm gì | Rule chính |
|---|---|---|
| **Dashboard** | Tài khoản mới, đơn, buổi phỏng vấn, việc cần chú ý | Chỉ số theo kỳ và kỳ trước |
| **Accounts** | Khóa, mở khóa, cấu hình riêng, chỉnh ví | Chỉ khóa Candidate và Recruiter; lý do 1–500 ký tự hiển thị cho người dùng; có thời hạn hoặc vô thời hạn; có audit |
| **Limit increase requests** | Duyệt xin tăng hạn mức | Người dùng gửi, Admin quyết |
| **Job Posting Moderation** | Duyệt tin | Xem [hành trình 1, bước 4](01-recruitment-journey.md) |
| **Marketplace Review** | Duyệt avatar | Xem [file 03](03-coins-and-marketplace.md) |
| **Business Settings** | Giá, số câu, follow-up, hạn mức, timeout, adaptive | Mỗi lần lưu là một phiên bản; lưu đè phiên bản cũ bị từ chối; áp cho hoạt động **mới**, có hiệu lực trong khoảng 10 giây |
| **Interview Guidelines** | Hướng dẫn phong cách phỏng vấn cho AI | |
| **Interview Sessions** | Xem thông tin vận hành buổi phỏng vấn | **Không** xem nội dung, recording, transcript |
| **Payment Transactions / Revenue** | Doanh thu, giao dịch, coin đã chi, CSV | |
| **Access Audit** | Recruiter nào mở recording/transcript của ai, lúc nào | Chỉ ai, gì, khi nào; không có nội dung |
| **AI costs, Voices, Question taxonomy, Scoring guides** | Chi phí AI, giọng đọc, danh mục | |

**Giá trị mặc định đáng nhớ**

| Thiết lập | Mặc định | Khoảng |
|---|---|---|
| Số câu chính | 8 | theo cấu hình |
| Follow-up mỗi câu | 1 | tối thiểu 1 |
| Bỏ phiên khi không hoạt động | 15 phút | 1–1.440 |
| Tin tuyển dụng đang hoạt động | 20 | 1–1.000 |
| Question Bank dùng lại | 100 | 1–50.000 |
| Thao tác AI mỗi ngày | 100 | 1–10.000 |

Hạn mức áp theo thứ tự: **cấu hình riêng của người dùng → cấu hình hệ thống → mặc định trong code**. Admin hạ hạn mức thấp hơn số đang dùng thì **không xóa dữ liệu**, chỉ chặn tạo thêm (kể cả khôi phục mục đã lưu trữ).

*Hội đồng hỏi*

- *Khóa Recruiter đang có tin mở thì ứng viên ra sao?* Tin ẩn khỏi Job Board, không nhận đơn mới; dữ liệu và hoàn tiền không bị đụng tới; mở khóa thì hiện lại.
- *Admin đổi giá khi người dùng đang trả?* Server so giá người dùng đã thấy; khác thì yêu cầu xác nhận lại.
- *Ai giám sát Admin?* Thao tác trên tài khoản và ví có audit log.

## 4. Quyền riêng tư

| Dữ liệu | Ai xem | Lưu bao lâu |
|---|---|---|
| Video phỏng vấn tuyển dụng | Chỉ Recruiter sở hữu tin | 90 ngày sau quyết định cuối |
| Transcript, điểm tuyển dụng | Chỉ Recruiter sở hữu tin | Dọn theo job retention khi được bật (mặc định 365 ngày) |
| CV bị loại ở vòng CV | Recruiter của tin | Dọn khi bật retention (mặc định 180 ngày) |
| Âm thanh luyện tập | Không lưu | Chỉ giữ chữ |

**Rules**

- Đồng ý ghi hình gồm **ba ô bắt buộc**: ghi hình, AI phỏng vấn và chấm, AI phân tích bản ghi. Không tick đủ thì không bắt đầu được. Phiên bản và thời điểm đồng ý được lưu. Server có thêm cờ `RECORDING_CONSENT_REQUIRED` để cưỡng chế.
- Link xem video có hạn **5 phút**.
- Mỗi lần mở recording hoặc transcript ghi một dòng audit **trước khi** trả dữ liệu; không ghi được thì không trả.
- Người dùng **Download my data** và **Delete account** được tại Settings.
- Retention **tắt mặc định**, bật bằng cấu hình triển khai.

*Hội đồng hỏi*

- *Gửi dữ liệu ứng viên cho AI bên ngoài?* Có gửi nội dung cần chấm; tên ứng viên được che trong văn bản gửi đi. Đây là lý do có ô đồng ý riêng cho AI.
- *Xóa tài khoản thì dữ liệu đi đâu?* Buổi phỏng vấn, Role Profile, JD và liên kết roadmap bị xóa theo.

## 5. Giới hạn nên tự nói trước

Nói trước thì là quyết định phạm vi, bị phát hiện thì thành lỗi.

- Phỏng vấn chỉ bằng tiếng Anh.
- Không xác thực khuôn mặt hay chống thi hộ tự động.
- Điểm do LLM chấm theo rubric, không phải thước đo tuyệt đối; người quyết định cuối.
- Không phải ATS: dừng ở Approve/Reject, không có offer hay lịch hẹn.
- Không mở lại tin đã đóng.
