# Scoring Guides (rubric, "Barem")

Một câu tóm tắt: **rubric là danh sách tiêu chí, mỗi tiêu chí gắn một metric và một thang điểm; AI cho điểm từng tiêu chí, server cộng lại.**

## 1. Màn hình

- Recruiter: `/recruiter/rubrics`, lọc **All / System templates / My scoring guides**, **Create scoring guide**, menu "More actions" (copy, archive, xóa).
- Admin: `/admin/rubrics`, quản lý **System templates**.
- Trong câu hỏi: chọn guide, **Customise a copy**, **New guide**, **Remove**.

## 2. Năm template hệ thống (dữ liệu demo)

| Template | Dùng cho câu | Tiêu chí / điểm |
|---|---|---|
| Compare options and choose | So sánh và chọn phương án | 5 / 14 |
| Describe hands-on technical experience | Kể việc đã làm | 4 / 10 |
| Diagnose and resolve a scenario | Tìm và sửa lỗi | 5 / 12 |
| Explain a mechanism and justify a solution | Giải thích cơ chế, giới hạn | 5 / 14 |
| Technical interview debrief | Tổng hợp | 5 / 25 |

## 3. Business rules

| Mục | Rule |
|---|---|
| Quyền | Admin quản system template; Recruiter quản guide riêng, được đọc và copy template đang active; Candidate không truy cập |
| Tên | ≤ 120 ký tự, không trùng |
| Mô tả | ≤ 1.000 ký tự |
| Tiêu chí | 1–10 tiêu chí; tên ≤ 160; điểm tối đa mỗi tiêu chí 1–10; hướng dẫn chấm ≤ 2.000 |
| Metric | Mỗi tiêu chí thuộc một metric trong danh mục |
| **Khóa** | Guide đã được câu hỏi nào dùng thì **không sửa, không xóa**; muốn đổi thì copy hoặc archive |
| Archive | Chặn dùng mới, giữ nguyên các tham chiếu cũ |
| Sửa đồng thời | Bản cũ bị từ chối "changed by someone else; reload" |

*Hội đồng hỏi*

- *Vì sao khóa guide đang dùng?* Nếu sửa được thì ứng viên trước và sau bị chấm theo thước khác nhau.
- *Câu dùng guide đã archive chấm thế nào?* Vẫn chấm bằng guide đó; archive chỉ chặn gắn mới.
- *Tiêu chí ảnh hưởng điểm tổng ra sao?* Điểm tiêu chí gộp theo metric, metric gộp theo trọng số của tin. Xem [bước 10](01-recruitment-journey.md).

**Ví dụ:** một câu có hai tiêu chí Technical Accuracy (tối đa 5 và 3) được 4 và 3. Điểm Technical Accuracy của câu = 100 × (4 + 3) / (5 + 3) = 87,50.

## 4. Grade colours (dải màu điểm)

Recruiter đặt 1–20 dải, nhãn ≤ 30 ký tự; mốc phải tăng dần và dải cuối kết thúc ở 100. Mặc định: đỏ đến 50%, vàng đến 70%, xanh phần còn lại. **Chỉ đổi cách hiển thị, không đổi điểm.**
