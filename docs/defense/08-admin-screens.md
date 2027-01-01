# Các màn hình Admin còn lại

Tổng quan quyền Admin và Business Settings ở [file 04](04-accounts-admin-security.md).

## 1. Limits (`/admin/entitlements`)

Giới hạn mặc định cho mọi tài khoản; override riêng đặt ở tab Limits của từng tài khoản.

| Giới hạn | Giá trị demo |
|---|---|
| Câu hỏi trong Question Bank | 100 (sửa trong Business Settings) |
| Câu một lần thao tác hàng loạt | 50 |
| Custom fields | 5 |
| Labels | 50 |
| Giá trị tự thêm mỗi danh sách | 10 |
| Labels trên một câu | 10 |
| Saved filters | 5 |
| AI kiểm tra diễn đạt trùng khi lưu | bật/tắt |

## 2. Limit increase requests

So mức hiện tại và mức xin, Admin nhập mức duyệt (được khác), **Approve** hoặc **Reject** (bắt buộc ghi chú). Mỗi yêu cầu chỉ quyết một lần.

## 3. Question Bank Setup (`/admin/question-bank`)

Nhãn và custom field **hệ thống**, mọi Recruiter đều thấy.

## 4. Question Taxonomy & AI Frameworks

- Cây chủ đề chung (tối đa 6 cấp).
- **Classification frameworks:** cấu hình cách AI phân loại câu; đặt một cái mặc định.

## 5. Interview Behavior Guidelines

| Mục | Lựa chọn |
|---|---|
| Tone | Neutral, Friendly, Formal, Challenging |
| Follow-up focus | Standard, Vague answers only, Thorough |
| Độ dài follow-up | Standard ≤ 300 ký tự, Concise ≤ 150 |
| Follow-up mỗi câu | Default, 1, 2 (không vượt trần của server) |
| Topics to avoid | Lương, gia đình, tuổi, sức khỏe, chính trị… |

**Rules:** lưu theo phiên bản; bản cũ bị từ chối; chỉ áp cho buổi **mới**.

*Hội đồng hỏi: Admin viết tự do vào prompt được không?* Không, chỉ chọn trong các lựa chọn định sẵn, nên không lèo lái được model theo cách ngoài kiểm soát.

## 6. Voice Profiles

- **Sync from provider:** thêm giọng mới, tắt giọng nhà cung cấp đã bỏ.
- Giọng đã dùng trong buổi phỏng vấn hoặc tin thì **chỉ tắt được**, không xóa.

## 7. Revenue và Payment Transactions

- Revenue chỉ tính **top-up PayOS đã trả**; coin luân chuyển nội bộ không phải doanh thu.
- So kỳ với kỳ trước hoặc cùng kỳ năm ngoái, chia theo người trả và gói, xuất CSV.
- Transactions liệt kê mọi thanh toán và luân chuyển coin; tiền tính USD, coin đếm riêng.

## 8. Accounts → chi tiết một người

Xem hồ sơ, ví, usage, hạn mức (tab Limits), audit log; khóa, mở khóa, chỉnh ví.
