# Các luồng còn lại

## 1. Lần đầu đăng nhập và hồ sơ

- Chọn vai **Candidate** hoặc **Recruiter** một lần; Admin không tự đăng ký được.
- `/profile`: tên 1–100 ký tự; ảnh JPEG/PNG/WebP ≤ 5 MB, tối đa 4096 × 4096. Trường công ty (tên ≤ 200, website HTTPS) chỉ cho Recruiter.
- Đổi ngôn ngữ English / Tiếng Việt. Phỏng vấn vẫn bằng tiếng Anh.

## 2. Dashboard

- **Candidate:** bước tiếp theo, điểm gần nhất và tốt nhất, biểu đồ luyện tập, metric cần cải thiện, đơn gần đây.
- **Recruiter:** đơn nhận và phỏng vấn theo ngày so kỳ trước, pipeline theo trạng thái, tin nhiều đơn nhất, usage.

## 3. Quản lý tin của Recruiter

**Màn hình:** `/recruiter/job-postings`: tìm theo tiêu đề, lọc trạng thái, sắp xếp; **Continue** (đang soạn) hoặc **View**.

| Thao tác | Điều kiện |
|---|---|
| Sửa | `pending` hoặc `rejected` |
| Rút khỏi hàng đợi | `pending` đã submit |
| Xóa | `pending` hoặc `rejected` và chưa có ai nộp đơn |
| Đóng nhận đơn | `open` |

## 4. Avatar Studio

**Màn hình:** `/avatar-studio`: số ô đã dùng, **Buy slots**, **Upload VRM**, **Create avatar**, xem 3D, xóa.

**Rules**

- Tạo từ ảnh qua Avaturn (người dùng đăng nhập Avaturn riêng), hoặc tải VRM 1.0 ≤ 100 MB kèm xác nhận quyền sử dụng.
- Mỗi lúc một lượt chuyển đổi; có hạn mức chuyển đổi mỗi ngày.
- Mua thêm ô: 1–100 ô một lần, mặc định 1 coin mỗi ô.
- Avatar **mua từ người khác không bán lại được**.
- Không xóa được avatar đang được tin hoặc buổi phỏng vấn dùng, hay đang có listing.
- Avatar tự tải chỉ mình dùng; muốn bán phải qua duyệt.

## 5. Job Board: lưu và chia sẻ

**Save** để xem lại ở tab Saved jobs; **Share**; **Practice for this job** biến JD thành mục tiêu luyện tập riêng, không liên quan tới việc ứng tuyển.

## 6. Email thông báo

| Sự kiện | Ai nhận |
|---|---|
| Xác minh email, đặt lại mật khẩu, khóa/mở khóa | Chủ tài khoản |
| Tin được submit | Admin |
| Tin được duyệt hoặc từ chối | Recruiter |
| Nộp CV | Candidate và Recruiter |
| CV được duyệt/từ chối, nhắc hạn phỏng vấn, quá hạn, quyết định cuối | Candidate |
| Đã phỏng vấn xong, đóng nhận đơn, đóng tin | Bên liên quan |
| Listing được duyệt/từ chối/tạm ngưng, mua và bán avatar | Người bán / người mua |

Gửi email lỗi **không** làm hỏng thao tác chính.

## 7. Tải dữ liệu và xóa tài khoản

**Màn hình:** `/settings` → **Download my data**, **Delete account**.

**Rules**

- Xác nhận bằng chữ `DELETE` hoặc email của mình, kèm mật khẩu hoặc mã 2FA; tài khoản không có cả hai thì phải vừa đăng nhập lại trong 10 phút.
- Còn công việc hoặc thanh toán dang dở thì chưa xóa được.
- Còn coin thì phải đồng ý bỏ.
- Admin không xóa được tài khoản theo đường này.
- Link tải trong gói dữ liệu có hạn ngắn.
