# Coin, thanh toán và Avatar Marketplace

## 1. Vì sao dùng coin

Một đơn vị nội bộ cho mọi khoản chi (luyện tập, slot phỏng vấn, avatar), thay cho gói hội viên. Trả theo mức dùng, và hoàn tiền được trong nội bộ mà không phải gọi cổng thanh toán.

Admin **không có ví**.

## 2. Ví và nạp coin

**Màn hình:** Billing (`/billing`, `/recruiter/billing`): **Available balance**, **Add coins**, lịch sử Coin activity, lọc theo loại, **Export CSV**.

**Gói hiện tại** (dữ liệu demo, Admin/DB quản lý)

| Gói | USD | Coin |
|---|---|---|
| Starter | 1 | 20 |
| Practice | 3 | 65 |
| Team | 6 | 180 |
| Studio | 12 | 420 |

**Rules**

- Giá hiển thị **USD**; PayOS thu **VND**, server quy đổi theo tỷ giá lúc tạo đơn và lưu cả hai số (xem [../CURRENCY.md](../CURRENCY.md)).
- Coin chỉ cộng khi PayOS xác nhận đã trả **đủ số VND kỳ vọng**; trả thiếu bị từ chối.
- Xác nhận đến bằng webhook hoặc bằng đồng bộ khi người dùng quay lại; cộng **đúng một lần**.
- Chỉ xem và đồng bộ được giao dịch của chính mình.
- Trạng thái: `pending`, `success`, `failed`, `cancelled`.

*Hội đồng hỏi*

- *Trả tiền xong mà server chết?* Đơn còn `pending`; khi có webhook lại hoặc đồng bộ thì hỏi PayOS và cộng.
- *Giả webhook?* Webhook được kiểm tra chữ ký, và trạng thái luôn được đối chiếu lại với PayOS.
- *Cộng hai lần?* Chỉ chuyển từ chưa thành công sang thành công mới cộng, trong transaction.

## 3. Chi và hoàn

| Khoản | Ai trả | Lúc nào | Mặc định | Hoàn |
|---|---|---|---|---|
| Buổi luyện tập | Candidate | Khi bắt đầu | 5 coin | Không |
| Slot phỏng vấn | Recruiter | Khi nạp cho tin | 20 coin / slot | Slot chưa dùng, khi tin đóng |
| Ô chứa avatar | Candidate, Recruiter | Khi mua thêm | 1 coin | Không |
| Mua avatar | Người mua → người bán | Khi mua | Người bán đặt | Không |
| Thi tuyển dụng | Không ai | | Miễn phí cho Candidate | |

Khoảng cấu hình của Admin: giá luyện tập 0–1.000; giá slot 1–1.000; giá sàn và trần marketplace 1–1.000.000.

**Rules**

- Số dư không bao giờ âm; trừ tiền và ghi giao dịch trong cùng transaction với việc được mua.
- Đổi giá không ảnh hưởng thứ đã mua: slot lưu giá lúc mua.
- Admin điều chỉnh ví người khác được (±1.000.000, bắt buộc lý do, có audit), không tự điều chỉnh ví của mình.

## 4. Avatar Marketplace (F-28)

**Màn hình người dùng:** `/marketplace` (Explore avatars, Avatars I Sell, My avatar studio, lọc giá, sắp xếp), **Sell an avatar**.
**Màn hình Admin:** Marketplace Review (`/admin/marketplace`): In review, Live, Changes requested, Suspended, Delisted, Draft.

**Trạng thái listing:** `draft` → Submit → `pending` → Admin duyệt → `active`, hoặc `rejected` (phải sửa mới submit lại). `active` có thể bị người bán **delist** hoặc Admin **suspend**.

**Rules**

- Chỉ bán avatar **do mình tạo và còn sở hữu**, model đã sẵn sàng.
- Avatar làm từ ảnh người thật phải có **đồng ý chia sẻ hình ảnh** và khai quyền sử dụng; thiếu thì Admin không duyệt được.
- Giá 1–1.000.000 coin. Người mua trả đúng giá đã xác nhận; giá đổi giữa chừng thì bị từ chối.
- Coin chuyển **toàn bộ** cho người bán, nền tảng chưa thu phí.
- Mua bằng idempotency key: bấm hai lần chỉ trừ một lần.
- Admin xem đúng bản người bán gửi trước khi công khai.

*Hội đồng hỏi*

- *Nền tảng kiếm tiền ở đâu?* Bán coin, phí luyện tập, slot phỏng vấn, ô chứa avatar. Marketplace chưa thu hoa hồng; đó là lựa chọn phạm vi, nói thẳng.
- *Ai đó đăng mặt người nổi tiếng?* Khai đồng ý và quyền, Admin duyệt trước, suspend được sau. Hệ thống không tự nhận diện khuôn mặt.
- *Hai người mua cùng lúc hết tiền?* Ví được khóa theo thứ tự cố định trong transaction, tránh deadlock và số âm.
