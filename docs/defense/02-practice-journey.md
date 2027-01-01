# Hành trình 2: Candidate luyện phỏng vấn

Một câu tóm tắt: **Candidate đưa JD mình nhắm tới, xác nhận yêu cầu, phỏng vấn thử với avatar, nhận báo cáo có điểm và nhận xét, rồi luyện tiếp đúng chủ đề còn yếu.**

Phân biệt ngay: **Role Profile** là mục tiêu luyện tập riêng của Candidate. **Job Posting** là tin tuyển dụng của Recruiter. Hai thực thể khác nhau, không dùng chung dữ liệu chấm.

## Bước 1. Tạo Role Profile

**Màn hình:** Role Profiles → **Add Role Profile** (`/role-profiles`, `/interviews/new/job-description`). Tab **Paste text** / **Upload PDF** → **Continue**. Thanh bước: Add requirements → Review requirements → Ready to practice.

**Rules**

- JD 100–20.000 ký tự; PDF ≤ 5 MB; văn bản không giống JD thì từ chối.
- **Chỉ vai trò kỹ thuật phần mềm.**
- Chỉ Candidate có Role Profile.

## Bước 2. Xem lại và xác nhận yêu cầu

**Màn hình:** trang review (`/role-profiles/{id}`), trạng thái "Needs review" → "Confirmed".

**Rules**

- Từ 1 đến 200 yêu cầu **kỹ thuật**; kỹ năng mềm bị bỏ; không trùng tên.
- Phải chọn seniority trước khi **Confirm**.
- Tên vai trò 1–200 ký tự và phải gọi tên một vai trò.
- Chỉ Role Profile đã confirm mới luyện được.
- Xóa Role Profile đã luyện: **ẩn khỏi danh sách**, giữ lịch sử và báo cáo. Còn buổi phỏng vấn dang dở thì chưa xóa được.

*Hội đồng hỏi: sao bắt xác nhận?* AI trích xuất có thể sai hoặc thiếu; câu hỏi sinh từ yêu cầu, nên người dùng phải chốt đầu vào.

## Bước 3. Chọn người phỏng vấn và phòng

**Màn hình:** `/interviews/new/setup`: Role & topic → Interviewer & room → Check & start.

**Rules**

- Cần đủ: Role Profile đã confirm, ngân hàng câu hỏi sẵn sàng, avatar dùng được, voice dùng được, môi trường phòng. Thiếu gì màn hình báo đúng mục đó.
- Kiểm tra mic trước khi bắt đầu.

## Bước 4. Phỏng vấn thử

**Rules**

- Giá một buổi: mặc định **5 coin** (Admin cấu hình, có thể là 0), trừ khi bắt đầu. Resume **không** trừ lại. Bấm Start hai lần không tạo hai buổi (idempotency key).
- Số câu chính: mặc định 8, mỗi câu tối đa 1 follow-up (cấu hình được).
- Chọn câu: **ngẫu nhiên** trong ngân hàng nhưng phải phủ đủ metric; ưu tiên chủ đề chưa đạt.
- Được nhờ nhắc lại hoặc diễn đạt lại câu hỏi (mặc định 2 lần mỗi câu, 8 lần mỗi buổi; chỉ ở luyện tập).
- Adaptive: độ khó tăng giảm theo chất lượng câu trả lời; early stop sau 3 câu yếu liên tiếp.
- Luyện tập **không ghi hình**; âm thanh chỉ chuyển thành chữ, không lưu.
- Rời giữa chừng: kết thúc và chấm phần đã trả lời, không hoàn coin.
- Giới hạn chi phí AI: có hạn mức thao tác AI mỗi ngày cho từng người.

*Hội đồng hỏi*

- *Vì sao luyện tập ngẫu nhiên còn tuyển dụng cố định?* Luyện tập cần đa dạng; tuyển dụng cần công bằng.
- *Vì sao luyện tập trả coin còn thi tuyển dụng miễn phí?* Người hưởng lợi trả tiền: luyện tập là cho Candidate, sàng lọc là cho Recruiter.

## Bước 5. Báo cáo

**Màn hình:** lịch sử (`/history`, `/interviews`) → báo cáo: điểm tổng, điểm từng metric, cách tính, nhận xét từng câu.

**Rules**

- Công thức chấm giống tuyển dụng (xem [hành trình 1, bước 10](01-recruitment-journey.md)); khác ở chỗ Candidate **xem được đầy đủ**.
- Điểm có thể là `complete`, `partial` hoặc không cho điểm tổng.

## Bước 6. Learning Roadmap

**Màn hình:** `/roadmaps`: danh sách chủ đề theo Role Profile, trạng thái, điểm trung bình, **Practice this topic** / **Practice generally**.

**Rules**

- Điểm chủ đề = trung bình **5 câu gần nhất** thuộc chủ đề.
- Trạng thái: `not_started`, `in_progress`, `achieved`. Đạt khi đủ 5 câu và trung bình **≥ 80**. Chưa đủ 5 câu thì điểm chỉ là tạm tính.

*Hội đồng hỏi: vì sao 5 câu và 80?* Một câu tốt có thể là may; cửa sổ 5 câu đo phong độ gần đây. Ngưỡng là quyết định sản phẩm, nói thẳng như vậy, đừng bịa nghiên cứu.
