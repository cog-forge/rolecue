# Question Bank (ngân hàng câu hỏi dùng lại của Recruiter)

Một câu tóm tắt: **mỗi câu hỏi là một "work item" có mã (`QB-42`), có đáp án mẫu, rubric, nhãn, trường tự định nghĩa và lịch sử; viết một lần, dùng cho nhiều tin.**

Phân biệt: **Question Bank** là kho riêng của Recruiter. **Câu hỏi của tin** là bản chụp (copy) khi import; sửa hay xóa trong kho không làm đổi tin đã có.

## 1. Danh sách (`/recruiter/question-bank`)

**Trên màn hình:** ô tìm (phím `/`), **Filter**, **Saved filters**, sắp xếp, **Columns**, chọn nhiều dòng, **New question**, **Labels & fields**, đồng hồ dung lượng "n of m questions used · Buy more", tab Questions / Scoring Guides.

**Rules**

- Trang 10, 25, 50 hoặc 100 dòng; tối đa 12 cột hiển thị, 12 trường ghim ở bộ lọc.
- Lọc nhiều điều kiện theo trường (kể cả trường tự định nghĩa); lưu thành Saved filter, tên không trùng, tối đa 5.
- Thao tác hàng loạt: tối đa 50 câu một lần.
- Chỉ thấy câu của chính mình.

## 2. Tạo câu (`/recruiter/question-bank/new`)

**Trên màn hình:** Question (0/1000), Reference answer, Classification (Topic, Level, Difficulty, Type), Scoring guide, Labels, Source, Skills tested, Weight, Verified, Reference link, Interviewer note; khối **Ready to use n of 5 done**; **Save as draft**.

**Rules**

| Mục | Rule |
|---|---|
| Question | 1–1.000 ký tự, phải là câu có nội dung, không chứa lệnh điều khiển AI |
| Ready | Đủ 5: có câu hỏi, đáp án mẫu, rubric, topic, mọi trường bắt buộc. Thiếu thì là **draft** |
| Difficulty | easy, medium, hard (đổi tên hoặc thêm giá trị riêng được) |
| Tag, label | Tối đa 10 mỗi câu |
| Follow-up probes | Tối đa 5, mỗi ý ≤ 200 ký tự. Interviewer chỉ dùng các ý đã duyệt |
| Red flags | Tối đa 5: dấu hiệu câu trả lời yếu |
| Private notes | ≤ 2.000 ký tự; không bao giờ tới ứng viên hay interviewer |
| Thời gian trả lời | 30–600 giây |

*Hội đồng hỏi: sao cho lưu nháp thiếu đáp án?* Recruiter hay ghi nhanh ý hỏi trước. Nháp không import được vào tin, nên không ảnh hưởng chấm điểm.

## 3. Chi tiết một câu (`/recruiter/question-bank/{key}`)

**Trên màn hình:** sửa tại chỗ, Scoring guide kèm từng tiêu chí và điểm, **Customise a copy**, số lần câu được dùng, **Interview performance**, tab **Activity / Versions / Links / Usage**. Phím tắt `e`, `[`, `]`.

**Rules**

- Mã `QB-n` không đổi.
- Mọi thay đổi ghi vào Activity; có phiên bản và **revert** về bản cũ.
- Hai người hoặc hai tab cùng sửa: bản gửi sau bị từ chối "modified by another request; reload and retry" (optimistic concurrency).
- Liên kết giữa câu: `variant_of`, `follow_up_of`, `duplicates`, `replaces`; không tự liên kết, không tạo cặp ngược chiều.

*Hội đồng hỏi: sửa câu trong kho thì ứng viên đã thi có bị chấm lại không?* Không. Tin và buổi phỏng vấn giữ bản chụp.

## 4. Lưu câu từ tin vào kho (Save to Bank)

**Rules**

- Chỉ lưu câu **hoàn chỉnh**: có rubric đang dùng và đáp án mẫu hợp lệ. 1–100 câu một lượt.
- Xem trước rồi mới xác nhận. Mỗi câu được phân loại `new`, `exact_duplicate` hoặc `similar`, so với kho **và** với các câu khác trong cùng lượt.
- Kiểm tra trùng theo tầng: trùng chính xác → trùng từ ngữ → (tùy chọn) AI kiểm tra cùng ý. Cùng ý nhưng khác level là `similar`, vẫn lưu mới được.
- Với mỗi câu chọn: `save_new`, `skip`, `replace_old`, `merge_tags`. Chỉ thay hoặc gộp được đúng câu mà bản xem trước đã khớp.
- Bộ kiểm tra lỗi thì câu đó được liệt kê là **chưa kiểm tra**, không giả vờ là mới (N-6).
- AI gợi ý topic và loại câu dựa trên các câu tương tự của chính Recruiter; Recruiter quyết định.

**Import vào tin:** chọn 1–50 câu `ready`, chụp bản sao vào tin đang sửa được.

*Hội đồng hỏi: vì sao không chỉ dùng AI để tìm trùng?* Tầng rẻ và tất định chạy trước, nhanh và giải thích được; AI chỉ thêm khả năng bắt câu diễn đạt khác, và tắt được.

## 5. Tổ chức (`/recruiter/question-bank/settings`)

| Tab | Làm gì | Rule |
|---|---|---|
| Topics | Cây chủ đề riêng cạnh chủ đề chung | Recruiter lồng tối đa 8 cấp; chủ đề chung do Admin quản, không sửa được; phải dời hoặc xóa chủ đề con trước |
| Labels | Nhãn có màu | Tên 1–32 ký tự, không trùng; tối đa 50 nhãn; đổi tên không đổi định danh |
| Custom fields | Trường riêng (ví dụ client, team) | Tối đa 5; trường chọn có 1–50 giá trị; kiểu và khóa không đổi sau khi tạo |
| Question values | Đổi tên, ẩn, thêm difficulty, type, seniority, status | Giá trị có sẵn chỉ ẩn, không xóa; tối đa 10 giá trị tự thêm mỗi danh sách; xóa giá trị đang dùng phải chọn giá trị thay thế |
| Your defaults | Giá trị mặc định khi tạo câu, kiểu xem | |

Khôi phục mục đã lưu trữ được tính như tạo mới, nên vẫn chịu hạn mức.

## 6. Dung lượng và hạn mức

**Thứ tự áp hạn mức:** override riêng do Admin đặt (có thể có ngày hết hạn) → cấu hình tài khoản → gói → hệ thống → mặc định trong code.

**Mua thêm dung lượng**

- **1 coin = thêm 100 câu trong 30 ngày**; tối đa 1.000 coin một lần mua; không hoàn.
- Mua lặp cùng idempotency key không trừ tiền lần hai.
- Hết hạn: cảnh báo trong **14 ngày**. Quá 14 ngày mà kho vẫn vượt hạn mức thì hệ thống **xóa ngẫu nhiên** đúng số câu vượt. Mua kịp trong thời gian đó thì giữ nguyên.

**Xin tăng hạn mức:** phải cao hơn mức hiện tại, lý do 3–300 ký tự; Admin duyệt (có thể cho con số khác) hoặc từ chối kèm ghi chú.

*Hội đồng hỏi: xóa ngẫu nhiên nghe rất nguy hiểm?* Đây là quyết định sản phẩm: dung lượng là thuê có hạn, có 14 ngày báo trước và đường mua tiếp; câu đã import vào tin không bị ảnh hưởng. Nói thẳng nhược điểm: người dùng không chọn được câu bị xóa, hướng cải tiến là cho chọn hoặc lưu trữ thay vì xóa.
