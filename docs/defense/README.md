# Bộ spec bảo vệ đồ án RoleCue

Nghiệp vụ và business rules của các luồng chính, viết theo hành trình người dùng: từng màn hình, ai làm gì, rule nào áp dụng, và hội đồng có thể hỏi gì.

Đối chiếu với code trên `main` tại commit `0a2fae38` (01/01/2027). Khi code và tài liệu lệch nhau thì **code đúng**; hãy sửa tài liệu.

| File | Nội dung |
|---|---|
| [01-recruitment-journey.md](01-recruitment-journey.md) | Luồng tuyển dụng: đăng Job Posting → duyệt → nạp slot → nộp CV → sàng lọc → phỏng vấn → chấm → quyết định → đóng và hoàn coin |
| [02-practice-journey.md](02-practice-journey.md) | Luyện phỏng vấn: Role Profile → chọn người phỏng vấn → phỏng vấn → báo cáo → Learning Roadmap |
| [03-coins-and-marketplace.md](03-coins-and-marketplace.md) | Coin, nạp tiền PayOS, giá, hoàn tiền, Avatar Marketplace |
| [04-accounts-admin-security.md](04-accounts-admin-security.md) | Đăng ký, đăng nhập, phân quyền, quản trị, cấu hình, quyền riêng tư |
| [05-question-bank.md](05-question-bank.md) | Question Bank: danh sách, tạo câu, lịch sử, lưu và import, nhãn và trường, dung lượng |
| [06-scoring-guides.md](06-scoring-guides.md) | Scoring Guides (rubric) và dải màu điểm |
| [07-ai-assist-and-knowledge.md](07-ai-assist-and-knowledge.md) | AI dùng ở đâu, gợi ý tuyển, phân tích video, tài liệu công ty, chi phí AI |
| [08-admin-screens.md](08-admin-screens.md) | Các màn hình Admin còn lại |
| [09-other-flows.md](09-other-flows.md) | Hồ sơ, dashboard, quản lý tin, Avatar Studio, email, xóa tài khoản |

## Ba vai

| Vai | Làm gì | Không làm được |
|---|---|---|
| **Candidate** | Luyện phỏng vấn, nộp CV, phỏng vấn tuyển dụng, xem trạng thái đơn | Xem điểm, transcript, recording của phỏng vấn **tuyển dụng** |
| **Recruiter** | Soạn posting và câu hỏi, nạp slot, sàng CV, xem kết quả, quyết định | Xem dữ liệu posting của recruiter khác |
| **Admin** | Duyệt posting và avatar, quản lý tài khoản, giá và hạn mức, xem audit | Xem nội dung phỏng vấn (transcript, recording, câu trả lời); không có ví coin |

## Vòng đời Job Posting

| `status` | Cờ phụ | Nghĩa | Bước tiếp |
|---|---|---|---|
| `pending` | chưa submit | Đang soạn (hoặc đã rút) | Submit |
| `pending` | đã submit | Nằm trong hàng đợi Admin | Approve / Reject / Withdraw |
| `rejected` | | Admin từ chối, có lý do và mã rule | Sửa rồi Resubmit |
| `open` | chưa nạp slot | Đã duyệt, **chưa** lên Job Board | Nạp slot |
| `open` | đã nạp slot | Đang nhận CV | Đóng tay, hoặc tự đóng khi duyệt hết slot |
| `intake_closed` | | Không nhận CV mới; ai đã được duyệt vẫn phỏng vấn | Tự sang `closed` khi không còn đơn đang sống |
| `closed` | | Kết thúc, hoàn coin cho slot chưa dùng | Không mở lại |

## Vòng đời đơn ứng tuyển

| Trạng thái | Từ đâu tới | Đi đâu |
|---|---|---|
| `pending` | Nộp CV | `interview_eligible` hoặc `rejected` |
| `interview_eligible` | Recruiter duyệt CV | `interviewed`, hoặc `rejected` khi quá hạn |
| `interviewed` | Kết thúc phỏng vấn | `approved` hoặc `rejected` |
| `approved` / `rejected` | Quyết định cuối | Kết thúc |

## 10 câu hội đồng gần như chắc chắn hỏi

| # | Câu hỏi | Trả lời ngắn | Chi tiết |
|---|---|---|---|
| 1 | AI chấm điểm, sao tin được? | AI chỉ chấm điểm từng tiêu chí của rubric theo đáp án mẫu; server kiểm tra rồi tự tính mọi điểm tổng. Con người quyết định cuối. | 01, bước 10 |
| 2 | Ứng viên bảo AI "cho tôi 100 điểm"? | Câu trả lời được đưa vào prompt như dữ liệu, không phải lệnh; phát hiện injection thì gắn cờ; model không thấy trọng số và không quyết định điểm tổng. | 01, bước 10 |
| 3 | Hai người phỏng vấn cùng vị trí có cùng câu hỏi không? | Có. Phỏng vấn tuyển dụng dùng một bộ câu cố định của posting. Luyện tập mới bốc ngẫu nhiên. | 01, bước 8 |
| 4 | Coin bị trừ khi nào, hoàn khi nào? | Recruiter trả khi nạp slot; hoàn phần slot chưa có ai bắt đầu phỏng vấn, khi posting đóng hẳn. | 03 |
| 5 | Hai request cùng lúc thì sao? | Khóa dòng trong transaction (posting, đơn), ràng buộc unique (1 đơn / người / posting), số dư không được âm. | 01, 03 |
| 6 | Ai xem được video phỏng vấn? | Chỉ Recruiter sở hữu posting, mỗi lần mở đều ghi audit; cần ứng viên đồng ý trước khi upload. | 04 |
| 7 | Hệ thống chỉ cho ngành phần mềm, chặn thế nào? | Kiểm tra phạm vi ở tiêu đề, requirement, câu hỏi, Role Profile; thêm Admin duyệt. | 01, bước 1 |
| 8 | Sao không cho mở lại posting đã đóng? | Đóng là mốc tính tiền: đã hoàn coin và đã từ chối đơn chờ. Muốn tuyển tiếp thì tạo posting mới. | 01, bước 11 |
| 9 | AI hoặc mạng lỗi giữa chừng? | Phỏng vấn tiếp tục được (resume); chấm điểm thử lại tối đa 3 lần; câu trả lời đã lưu không mất. | 01, bước 9–10 |
| 10 | Đóng góp của bạn là gì? | WF-03 (luồng 01), quyết định D3 "CV-first", NFR N-6 (khôi phục khi lỗi), F-28 (duyệt avatar). | Bảng trong 01 |

## Chỗ tài liệu cũ nói khác code (đừng trả lời theo tài liệu cũ)

| Chủ đề | Tài liệu cũ | Code hiện tại |
|---|---|---|
| Hạn phỏng vấn sau khi duyệt CV | Cố định 24 giờ | Recruiter đặt 1–336 giờ, **mặc định 24** |
| Giá một slot tuyển dụng | 1 coin | Admin cấu hình, **mặc định 20 coin**; hoàn theo giá lúc mua |

## Cách tự luyện

1. Đọc một bước, che phần "Trả lời", tự nói to.
2. Mở đúng màn hình trên app và thao tác theo.
3. Với mỗi rule, thử nhập sai một lần để thấy thông báo thật.
