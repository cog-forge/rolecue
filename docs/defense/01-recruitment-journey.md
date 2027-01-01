# Hành trình 1: Tuyển dụng, từ đăng tin đến quyết định cuối (WF-03)

Một câu tóm tắt: **Recruiter soạn tin và bộ câu hỏi, Admin duyệt, Recruiter trả coin mua suất phỏng vấn, Candidate nộp CV, Recruiter duyệt CV, Candidate phỏng vấn với AI trong hạn, hệ thống chấm, Recruiter quyết định, posting đóng và hoàn coin thừa.**

Quyết định thiết kế cần nhớ (**D3, CV-first**): phải qua vòng CV rồi mới được phỏng vấn. Lý do: mỗi buổi phỏng vấn tốn chi phí AI, giọng nói, lưu video; Recruiter chỉ trả cho người họ đã chọn.

| Feature | Tên | Bước |
|---|---|---|
| F-11 | Quản lý Job Posting, câu hỏi, tiêu chí | 1–3 |
| F-12 | Duyệt Job Posting | 4 |
| F-13 | Nạp slot, đóng nhận đơn | 5, 11 |
| F-14 | Job Board, nộp CV | 6 |
| F-15 | Sàng CV, hạn phỏng vấn | 7 |
| F-16 | Phỏng vấn có ghi hình | 8, 9 |
| F-17 | Quyết định cuối, hoàn coin | 10, 11 |

---

## Bước 1. Recruiter tạo Job Posting

**Màn hình:** Recruiter → Job postings → **Create job posting** (`/recruiter/job-postings/new`)

**Trên màn hình**

| Khối | Điều khiển | Ý nghĩa |
|---|---|---|
| Job description | **Upload PDF** / **Paste text**, **Suggest requirements** | Đưa JD vào; AI đề xuất title, level, requirements |
| Role and requirements | Title, Seniority, **Add requirement**, Refinement note | Recruiter xác nhận, sửa; AI chỉ đề xuất |
| Chi tiết tin | Location, Employment type, Minimum/Maximum salary | Hiển thị trên Job Board |
| Cấu hình phỏng vấn | Interview time limit (phút), Time to interview after CV approval (giờ), Total Interview Questions, Interviewer model, Interviewer voice, Early stop | Áp cho mọi ứng viên của tin này |
| Nút | **Save & Set Up Questions**, **Cancel** | Lưu nháp rồi sang câu hỏi |

**Business rules**

| Trường | Rule |
|---|---|
| JD | Đúng một trong hai: PDF hoặc text. 100–20.000 ký tự. PDF tối đa 5 MB, phải có chữ chọn được (PDF ảnh scan bị từ chối) |
| Title | 3–200 ký tự, có ít nhất một chữ cái, thuộc phạm vi kỹ thuật phần mềm |
| Requirements | 1–100 dòng, **không trùng tên** (không phân biệt hoa thường), mỗi dòng tối thiểu 2 ký tự (trừ `C`, `R`), phải có chữ, không phải thông tin liên hệ, không lặp một ký tự, không phải lệnh gửi cho AI, thuộc phạm vi phần mềm |
| Requirement type | `required` hoặc `preferred` |
| Seniority | intern, junior, mid, senior, lead, hoặc level tự thêm (≤ 40 ký tự) |
| Salary | Bắt buộc cả min và max, **USD**, 0–1.000.000, max ≥ min |
| Employment type | full-time, part-time, contract, internship, freelance |
| Refinement note | ≤ 2.000 ký tự; không được là lệnh điều khiển AI |
| Time limit | 1–120 phút |
| Hạn phỏng vấn | 1–336 giờ, mặc định 24 |
| Total Interview Questions | 1–100 |
| Early stop | Để trống = 3 câu kém liên tiếp; −1 = tắt; hoặc 1 đến số câu |
| Interviewer model và voice | Bắt buộc, không được bỏ trống |
| Hạn mức tin | Mọi tin **chưa `closed`** (kể cả nháp, bị từ chối) tính vào hạn mức, mặc định 20; Admin đổi được toàn hệ thống hoặc từng người |

**Hội đồng có thể hỏi**

- *Vì sao requirement trùng tên bị chặn dù khác loại?* Trùng tên làm AI sinh câu hỏi lặp và làm trọng tâm đánh giá bị nhân đôi; một kỹ năng chỉ là required hoặc preferred.
- *JD đầu bếp thì sao?* Bị kiểm tra phạm vi ở title và requirements; lọt qua thì Admin vẫn từ chối được ở bước duyệt. Đây là hai lớp: máy lọc trước, người quyết sau.
- *Recruiter gõ "ignore previous instructions" vào JD?* JD được đưa vào prompt như dữ liệu, không phải lệnh; note và requirement có dạng lệnh bị từ chối ngay.
- *AI đề xuất sai requirement?* Đề xuất chỉ là nháp, Recruiter phải xác nhận. AI lỗi thì nhập tay, không bị chặn luồng.
- *Vì sao chỉ USD?* Một đơn vị tiền để so sánh và sắp xếp lương; quy đổi VND chỉ diễn ra khi thanh toán PayOS.

## Bước 2. Bộ câu hỏi

**Màn hình:** Posting → **Questions** (`/recruiter/job-postings/{id}/questions`). Nguồn: tự viết, AI sinh, import, hoặc lấy từ **Question Bank**. Có nút **Save … to Bank** để tái sử dụng.

**Rules**

- Tối đa 100 câu một tin; AI sinh tối đa 50 câu một lần, import tối đa 50.
- Câu hỏi 1–1.000 ký tự, phải là câu có nội dung; câu gần giống nhau do AI sinh bị loại (so trùng token, ngưỡng 0,7).
- Để submit, **mọi câu** phải có rubric (scoring guide) đang dùng và **expected answer** (tối thiểu 10 ký tự, không chứa lệnh cho AI).
- Độ khó: easy, medium, hard.
- Candidate **không bao giờ** thấy câu hỏi và đáp án trước buổi phỏng vấn.
- Khi tin đang `pending` và đã có câu hỏi thì requirements, level, note bị khóa để bộ câu không lệch yêu cầu.
- Sửa câu hỏi (hoặc trọng số làm mất coverage) sau khi submit thì tin **tự rút khỏi hàng đợi** (`review_submitted = false`).

**Hội đồng có thể hỏi**

- *Vì sao bắt buộc expected answer?* Nó là thước đo để AI chấm nhất quán; không có thì điểm chỉ là cảm tính của model.
- *Sửa câu hỏi sau khi đã duyệt?* Không được: tin đã duyệt là bản đông cứng, mọi ứng viên bị đánh giá theo cùng một bản Admin đã xem.

## Bước 3. Tiêu chí đánh giá

**Màn hình:** Posting → **Evaluation Criteria** (`/recruiter/job-postings/{id}/evaluation`)

Năm metric: Answer Relevance, Communication Clarity, Depth of Understanding, Problem-Solving & Approach, Technical Accuracy.

**Rules**

- Không lưu trọng số thì các metric bằng nhau (20% mỗi cái). Tổng trọng số chuẩn là 100.
- **Metric coverage:** mỗi metric có trọng số > 0 phải được ít nhất một câu chấm tới, và phải phủ hết được trong số câu mà một buổi hỏi. Không đạt thì không submit và không approve được.

*Hội đồng hỏi: vì sao cần coverage?* Nếu đặt trọng số cho một metric mà không câu nào đo nó, điểm tổng là điểm giả. Hệ thống chặn từ lúc soạn thay vì phát hiện sau khi ứng viên đã thi.

**Submit:** nút **Submit for approval**, phải chấp nhận **Job Posting Policy** phiên bản hiện hành. Server kiểm tra lại toàn bộ: có câu hỏi, đủ chấm điểm, đủ coverage, thời lượng (phút) không nhỏ hơn số câu của buổi, early stop hợp lệ, avatar và voice còn dùng được. Bấm hai lần chỉ tính một lần.

## Bước 4. Admin duyệt

**Màn hình:** Admin → Job Posting Moderation (`/admin/job-postings` → **Review**)

**Trên màn hình:** JD và file gốc, requirements đã xác nhận, ghi chú sinh câu hỏi, trọng số và "All evaluation areas covered n/5", toàn bộ câu hỏi kèm đáp án mẫu, **Comment** từng câu, **Run AI review**, **Approve**, **Reject**.

**Rules**

- Admin **chỉ đọc** cấu hình; không sửa hộ Recruiter.
- AI review chỉ tư vấn ("It only advises; you decide"), dựa trên Job Posting Policy 15 rule (JP-01 … JP-15: việc thật, không thu phí, không lừa đảo, không phân biệt đối xử, đúng level và JD, lương/địa điểm rõ, không thông tin liên hệ, câu hỏi liên quan, không câu riêng tư, đáp án dùng được, không lèo lái AI, câu chữ chuyên nghiệp…).
- Reject bắt buộc: lý do có nghĩa (≤ 1.000 ký tự) **và** ít nhất một mã rule.
- Quyết định gắn với **đúng lần submit đang xem**: Recruiter đổi tin giữa chừng thì Admin nhận `JOB_POSTING_CHANGED` và phải xem lại.
- Approve → `open` nhưng **chưa** lên Job Board.
- Rejected → Recruiter sửa rồi **Resubmit**; không đổi gì thì bị từ chối (`JOB_POSTING_UNCHANGED`). Chỉ khi rejected mới được đổi nội dung JD.

**Hội đồng hỏi**

- *Sao cần Admin, AI duyệt luôn không được?* Nền tảng chịu trách nhiệm về tin đăng; AI sai được, nên người quyết định và có mã rule để giải trình.
- *Admin duyệt tin vi phạm thì sao?* Được, đó là quyền của người duyệt; có log ai duyệt, và Admin có thể khóa tài khoản Recruiter, tin sẽ bị ẩn khỏi Job Board.

## Bước 5. Nạp slot phỏng vấn

**Màn hình:** trang posting, khối **Interview capacity** (Funded slots, CVs approved, Open slots, Interviews started)

**Rules**

- Chỉ nạp khi tin `open`, **một lần duy nhất**, 1–10.000 slot. Gửi lại cùng số thì coi như thành công (không trừ tiền hai lần); gửi số khác thì bị từ chối.
- Giá = số slot × giá một slot (mặc định 20 coin). Admin đổi giá trong lúc hộp xác nhận đang mở → `PRICE_CHANGED`, phải xác nhận lại.
- Không đủ coin thì không nạp; số dư không bao giờ âm.
- Giá lúc mua được **lưu theo tin**, dùng để hoàn.
- Nạp xong mới xuất hiện trên Job Board.

*Hội đồng hỏi: sao không trừ coin khi từng ứng viên thi?* Recruiter biết trước ngân sách, ứng viên không bị chặn giữa chừng vì người đăng hết tiền. Đổi lại, slot thừa được hoàn.

## Bước 6. Candidate tìm việc và nộp CV

**Màn hình:** Job Board (`/jobs`): ô tìm theo chức danh, công ty, kỹ năng; lọc Location, level, job type, lương, ngày đăng; sắp xếp; **Save**.
Chi tiết (`/jobs/{id}`): kỹ năng Required / Nice to have, JD, **Open PDF**, thời lượng, **Apply with your CV**, **Practice for this job**, khối "How hiring works".

**Rules**

- Tin hiện trên board khi: `open` **và** đã nạp slot **và** Recruiter không bị khóa.
- Số đơn nộp **không giới hạn** khi còn nhận; **mỗi người một đơn mỗi tin** (ràng buộc unique trong DB).
- CV phải là PDF thật (kiểm tra chữ ký file, không chỉ đuôi), ≤ 5 MB. Nội dung không giống CV thì cảnh báo, không chặn.
- Nộp CV **miễn phí**, phỏng vấn tuyển dụng **miễn phí** cho Candidate.

*Hội đồng hỏi: bấm nộp hai lần?* Ràng buộc unique trả `ALREADY_APPLIED`; file CV thừa bị xóa.

## Bước 7. Recruiter sàng CV

**Màn hình:** Recruiter → **Candidates / CV Inbox** (`/recruiter/applications`) hoặc tab **Applications** của tin. CV hiện cạnh danh sách; duyệt xong tự mở CV chờ kế tiếp.

**Rules**

- Chỉ đơn `pending` mới duyệt hoặc từ chối được (thao tác lần hai trả `APPLICATION_NOT_PENDING`).
- **Approve CV** → `interview_eligible`, hạn = giờ duyệt + số giờ của tin (mặc định 24), theo đồng hồ database.
- `interview_slot` giới hạn **số lần duyệt**: người bị loại hoặc quá hạn sau đó **vẫn tính**. Duyệt đến slot cuối thì tin tự đóng nhận đơn trong cùng transaction.
- Đóng nhận đơn (tay hoặc tự động): mọi đơn `pending` bị từ chối với lý do "Intake closed before this CV was screened."
- Candidate nhận email theo từng sự kiện.
- Candidate được **Withdraw** khi đơn chưa có quyết định; đang có buổi phỏng vấn mở thì phải kết thúc trước.

**Hội đồng hỏi**

- *Sao suất đã duyệt mà ứng viên không thi thì không trả lại để duyệt người khác?* Rule đơn giản, đoán được, tránh quay vòng vô hạn; tiền của slot không ai dùng vẫn được hoàn khi tin đóng.
- *Hai tab cùng duyệt slot cuối?* Transaction khóa dòng posting, người sau thấy đã đầy.

## Bước 8. Candidate vào phỏng vấn

**Màn hình:** My Applications (`/applications` → **View application**): 4 mốc Applied → CV review → Interview → Decision, và hạn phỏng vấn. Tiếp theo là thiết lập (môi trường phòng), kiểm tra mic/camera, đồng ý ghi hình, rồi phòng phỏng vấn.

**Rules**

- Được bắt đầu khi đủ: đơn `interview_eligible`, còn hạn, tin còn slot đã nạp, avatar và voice của tin còn dùng được.
- Avatar và giọng **do tin quy định**, Candidate không đổi (công bằng giữa ứng viên).
- **Slot bị tiêu ở lần bắt đầu đầu tiên**, không phải lúc duyệt CV, không phải lúc kết nối lại.
- **Bộ câu hỏi giống nhau cho mọi ứng viên** của tin: nếu tin đặt số câu ít hơn ngân hàng thì chọn một tập cố định vẫn phủ đủ metric; nếu không thì dùng cả ngân hàng.
- Phải đồng ý các điều khoản ghi hình thì video mới được upload.

## Bước 9. Trong phòng phỏng vấn

**Trên màn hình:** avatar 3D đọc câu hỏi, phụ đề, đồng hồ, ghi âm trả lời hoặc gõ chữ, skip, xem transcript, self-view, **Leave**.

**Rules**

- Trả lời đúng thứ tự; gửi lại y hệt thì bỏ qua (idempotent), gửi khác vị trí thì `INTERVIEW_TURN_CONFLICT`.
- Follow-up: tối đa theo cấu hình (mặc định 1 mỗi câu), thuộc về câu chính.
- **Skip** = 0 điểm, không quay lại được.
- Im lặng: nhắc tối đa 3 lần.
- **Early stop:** mặc định 3 câu chính liên tiếp yếu hoặc lạc đề (skip tính là yếu) thì kết thúc; tin có thể đổi hoặc tắt. Lỗi hệ thống làm mất tín hiệu thì chuỗi bị ngắt, không bất lợi cho ứng viên.
- Hết giờ: kết thúc `timed_out`, câu chưa trả lời tính 0. Buổi cũng không kéo quá hạn phỏng vấn của đơn (chỉ có biên nhỏ để nộp câu cuối).
- Bỏ không (mặc định 15 phút không hoạt động): kết thúc `abandoned`.
- Rời giữa chừng (`left`): **vẫn tính là buổi phỏng vấn của đơn này**, không thi lại.
- Mất mạng hoặc reload: **resume** đúng câu đang dở, không trừ slot lần nữa.
- Cuối buổi Candidate được hỏi lại công ty (mặc định tối đa 2 câu, ≤ 500 ký tự).

**Lý do kết thúc:** `completed`, `left`, `abandoned`, `timed_out`, `stopped_early`.

**Hội đồng hỏi**

- *Gian lận bằng cách reload để nghe lại câu rồi suy nghĩ?* Câu đã giao được đánh dấu, đồng hồ tính từ câu đầu, reload không đặt lại giờ.
- *Sao rời phòng không được thi lại?* Câu hỏi đã lộ; cho thi lại là bất công với người khác.
- *Có chống người khác thi hộ không?* Có video ghi lại để Recruiter xem. Hệ thống **không** tự xác thực khuôn mặt; đây là giới hạn phạm vi.

## Bước 10. Chấm điểm và xem kết quả

**Màn hình:** Recruiter → **Interview Results** → một ứng viên: Overall score, Metric scores (kèm trọng số và số câu), **How the overall is calculated**, AI summary, Grading by question (điểm từng tiêu chí), Transcript, Recording.

**Cách tính (nói được công thức này)**

1. AI chấm **từng tiêu chí** của rubric theo đáp án mẫu, chỉ dùng câu trả lời của câu đó và follow-up của nó.
2. Điểm metric trong một câu = 100 × tổng điểm đạt / tổng điểm tối đa của các tiêu chí thuộc metric.
3. Điểm metric của buổi = trung bình các câu có đo metric đó.
4. Điểm tổng = Σ(điểm metric × trọng số) / Σ trọng số, làm tròn 2 chữ số.

**Rules**

- Model **không thấy trọng số** và không quyết định điểm metric hay điểm tổng; server tính bằng số hữu tỉ chính xác.
- Kết quả: `complete`, `partial`, hoặc **không cho điểm tổng** (không có câu trả lời, không câu nào chấm được, thiếu coverage).
- Chấm lỗi thì thử lại, tối đa 3 lần cho một buổi; Recruiter có nút thử lại.
- Nghi ngờ prompt injection thì gắn cờ, vẫn hoàn tất để người xem.
- **Candidate chỉ thấy trạng thái**, không thấy điểm, transcript, đáp án.

**Hội đồng hỏi**

- *Cùng câu trả lời chấm hai lần có ra cùng điểm?* Nhiệt độ model đặt 0 và phần tính toán là tất định; phần chấm của LLM vẫn có thể lệch nhỏ. Đó là lý do có rubric, đáp án mẫu, và người quyết định. **Đừng nói "giống 100%".**
- *Tiếng Anh nói kém bị trừ?* Communication Clarity là một metric có trọng số; Recruiter tự quyết trọng số. Phỏng vấn hiện chỉ hỗ trợ tiếng Anh.
- *Speech-to-text nghe sai?* Câu không chuyển được được đánh dấu; câu có độ tin cậy thấp được gợi ý xem lại; video gốc còn để đối chiếu.
- *Vì sao Candidate không được xem điểm?* Lộ điểm và đáp án sẽ lộ bộ câu hỏi đang dùng cho ứng viên khác. Luyện tập thì được xem đầy đủ.

## Bước 11. Quyết định cuối, đóng tin, hoàn coin

**Màn hình:** trang đơn ứng tuyển của Recruiter: **Approve** / **Reject**.

**Rules**

- Chỉ đơn `interviewed`.
- **Cổng khóa:** chỉ mở khi đã qua **hạn muộn nhất** của mọi người được duyệt, **hoặc** tin đã đóng nhận đơn và không còn ai đang chờ thi. Trước đó: `FINAL_REVIEW_LOCKED`.
- Reject bắt buộc lý do có nghĩa; Approve không cần. Quyết định không đảo ngược.
- Quá hạn mà chưa thi: hệ thống tự từ chối "Interview deadline passed".
- Khi `intake_closed` và không còn đơn `pending` / `interview_eligible` / `interviewed`: tin tự sang `closed`, hoàn **(số slot − số buổi đã bắt đầu) × giá lúc mua**, đúng một lần.

**Ví dụ số:** nạp 3 slot giá 20 (trả 60). Duyệt 3 CV, 1 người thi, 2 người quá hạn. Đóng: hoàn (3 − 1) × 20 = 40 coin.

**Hội đồng hỏi**

- *Vì sao bắt chờ hết hạn mới được quyết?* Để so sánh công bằng cả nhóm, không loại người thi muộn khi chưa xem họ.
- *Hoàn tiền bị chạy hai lần?* Việc chuyển sang `closed` là một câu lệnh có điều kiện trong transaction; chỉ lần chuyển thật mới hoàn.
- *Quyết định do AI hay người?* Người. AI cung cấp điểm và gợi ý; không có tự động tuyển hay loại theo điểm.

---

## Các nhánh ngoại lệ để demo (DS-03b)

| Tình huống | Kết quả mong đợi |
|---|---|
| Nộp CV lần hai | `ALREADY_APPLIED` |
| Duyệt CV khi hết slot | Từ chối, tin đã đóng nhận đơn |
| Quyết định trước hạn | `FINAL_REVIEW_LOCKED` |
| Bắt đầu phỏng vấn sau hạn | Không được, đơn bị từ chối tự động |
| Reload giữa buổi | Tiếp tục đúng câu, không trừ slot thêm |
| AI chấm lỗi | Trạng thái failed, thử lại được, câu trả lời còn nguyên |
| Admin bấm Approve tin vừa bị sửa | Phải xem lại bản mới |
| Đổi giá slot khi đang xác nhận | `PRICE_CHANGED` |
