# Executive Prestige và template phòng phỏng vấn

## Duyệt phòng

Trong môi trường phát triển, mở [phòng mẫu](/dev/room). Chọn **Toàn cảnh** hoặc **Cửa vào** để xem nội thất. **Mặt bàn** cho phép quan sát laptop, sổ và bút. **Tay nắm** chuyển đến cận cảnh nhấn tay nắm khi avatar đang ngồi. **Ứng viên** dùng góc máy khi ngồi phỏng vấn.

Chọn một VRM đã chuyển đổi trên máy. Trình xem đọc tệp trong trình duyệt. **Phát từ đầu** chạy đoạn mở cửa, đi đến ghế, chào và ngồi. **Ngồi phỏng vấn** đưa đồng hồ về frame 433. Chọn **Phòng trống** để tháo avatar. Muốn so sánh hai avatar đã lưu trong kho, mở [Playground](/dev/avatar-playground) và chọn **Toàn thân**.

Chọn **Qua cửa** để xem lại đoạn sau khi nhả tay nắm. Từ frame 70 đến 155, avatar đi thẳng qua cửa, đổi chân trụ mỗi 17 frame. Khi ngồi, chọn **Suy nghĩ** hoặc **Ghi chú** để phát từng động tác. Tay trái đỡ hồ sơ, tay phải nhấc bút, viết hai dòng rồi cài bút lại. Chọn **Góc bên** rồi tua thanh thời gian để xem khuỷu tay, hướng bút và điểm tiếp xúc với giấy. Hồ sơ nằm trong lớp chuyển động và không được đóng gói vào phòng hay VRM.

Chu kỳ 18 giây sau khi ngồi chỉ dùng để duyệt chuyển động. Các nét bút mô phỏng không chứa thông tin ứng viên.

Hai trang duyệt này trả 404 trên bản production. Chế độ **Theo chuyển động** là góc máy kiểm tra. [Intro góc nhìn thứ nhất](interview-intro.md) dùng camera riêng của Phase 4. Xem [luồng phiên thật ở Phase 5](avatar-enhancement.md).

## Tạo lại phòng

Chạy từ thư mục frontend bằng Blender 5.3.1 trong một tiến trình riêng. Lệnh tạo lại tệp GLB cùng bản Blender có vật liệu đóng gói. Không cần VRM, Mixamo hay add-on VRM.

```sh
python3 scripts/rooms/pipeline.py build executive
```

- `scripts/rooms/environments/executive/scene.py` dựng kiến trúc và nội thất. `scripts/rooms/builder.py` cung cấp hình học, UV, vật liệu, mốc tương tác, gom mesh và xuất GLB. Tia dò trong BVH tính bóng tiếp xúc tĩnh trên thảm, mặt bàn, tấm lót và kệ. Màu đỉnh lưu kết quả cho trình duyệt.
- `.cache/executive/executive.blend` là tệp dựng cảnh. Lưu bản chỉnh tay ở tên riêng trước khi chạy lại.
- `.cache/executive/room.glb` là bản thử. Dùng thêm `--publish` để thay `public/rooms/executive/room.glb` sau khi kiểm tra. Lệnh cũ `blender -b --factory-startup -P scripts/rooms/executive.py` vẫn ghi bản public. GLB chứa geometry, texture và các điểm tương tác. Avatar và chuyển động không nằm trong GLB.
- `src/components/avatar-viewer/rooms/styles/executive.ts` khai báo ánh sáng, vật liệu bỏ qua khi đổ bóng và các góc máy kiểm tra. WebGL dùng HDR cho phản xạ, đèn cửa sổ có bản đồ bóng động và đèn cục bộ cho giá sách, cửa vào. Đèn Cycles trong Blender chỉ phục vụ xem trước.
- Mỗi canvas dùng một bản sao cây đối tượng với trạng thái cửa riêng. Các bản sao dùng chung texture và bộ đệm hình học.

## Tạo phòng mới

Chạy từ `frontend` với Python 3 và Blender trong PATH. Ví dụ dưới đây dùng mã `silicon-valley`. Thư mục và ID cần ổn định vì các thiết lập đã lưu dùng ID `silicon-valley-3d`.

```sh
python3 scripts/rooms/pipeline.py new silicon-valley "Silicon Valley"
python3 scripts/rooms/pipeline.py build silicon-valley
```

1. Lệnh `new` chép thiết kế và cấu hình ánh sáng Executive làm bản nháp. Thay kiến trúc, nội thất, vật liệu và đèn xem thử trong `scripts/rooms/environments/silicon-valley/scene.py`. Chỉnh đèn WebGL, vật liệu bỏ bóng và camera trong `src/components/avatar-viewer/rooms/styles/silicon-valley.ts`. Các phòng dùng chung 12 mốc trong `builder.ANCHOR_DEFAULTS`. Để thay vị trí riêng, dùng `empty` thay cho `anchor` tại mốc đó và dịch hình học tương ứng.
2. Dựng lại và xem `.cache/silicon-valley/silicon-valley.blend`. Dùng `build silicon-valley --publish` để ghi GLB vào `public/rooms/silicon-valley/`. Chuẩn bị riêng `lighting.hdr`, ảnh dự phòng `still.webp` và ảnh thu nhỏ `thumb.webp` trong cùng thư mục. Đây là thao tác trên máy cục bộ.
3. Đổi `enabled` thành `true` trong `scripts/rooms/environments/silicon-valley/room.json` rồi chạy các lệnh bên dưới. `sync` tạo lại `room-backgrounds.ts` và `api/internal/features/interviewsetup/domain/environments_generated.go`. Giữ cả hai tệp trong cùng thay đổi với asset và nguồn. Phòng tắt không xuất hiện trong danh mục.
4. Trước khi triển khai, chọn phòng trong `/dev/room` và duyệt với ít nhất hai VRM. Kiểm tra góc ứng viên, đường đi, tay nắm, ghế, vị trí viết, ánh sáng, ảnh dự phòng và FPS. Nếu cần loại khỏi danh mục, tắt `enabled` và chạy lại `sync`.

```sh
python3 scripts/rooms/pipeline.py sync
python3 scripts/rooms/pipeline.py check
python3 -m unittest discover -s scripts/rooms
bun run test tests/unit/components/avatar-viewer/motions/entrance.test.ts
```

CI kiểm tra cấu trúc GLB, mốc, định dạng đầu tệp HDR/WebP và độ đồng bộ danh mục. Kiểm thử chuyển động chạy trên từng phòng đã bật. Những bước này chưa đánh giá hình ảnh, va chạm toàn cảnh hoặc hiệu năng GPU.

Khi có nhiều phòng, phiên phỏng vấn đọc thiết lập hiện tại của hồ sơ luyện tập hoặc đơn ứng tuyển. Phiên mở lại có thể dùng phòng mới nếu người dùng đã đổi thiết lập. Khi thiếu thiết lập, mã phòng cũ hoặc truy vấn gặp lỗi, ứng dụng dùng Executive.

## Quy ước tương tác

Dùng mét, trục +Y hướng lên sau khi xuất glTF. Đoạn chuyển động hiện có đi theo +Z và ngồi quay mặt về +X. Dùng các Empty sau, giữ nguyên tên khi xuất. Đặt các điểm trong hệ tọa độ phòng, không xoay hoặc đổi tỷ lệ node gốc. Cửa có pivot thẳng đứng, không xoay khi đóng.

| Node              | Vị trí                                                                       |
| ----------------- | ---------------------------------------------------------------------------- |
| Spawn             | Điểm bắt đầu đường đi trên sàn                                               |
| Door              | Bản lề, cha của cánh cửa và Lever                                            |
| Lever             | Trục tay nắm trong hệ tọa độ của Door, xoay quanh +Z                         |
| Handle            | Điểm đặt khớp ngón trỏ trong hệ tọa độ của Lever                             |
| Seat              | Tâm mặt đệm                                                                  |
| ArmLeft, ArmRight | Mặt trên tay vịn tại điểm đặt cổ tay, theo phía của interviewer              |
| Candidate, Focus  | Mắt ứng viên và mục tiêu camera                                              |
| Chair             | Nhóm ghế di động, gốc ở (0, 0, 0), giữ Seat và hai mốc tay vịn ở vị trí cuối |
| DeskFocus         | Điểm nhìn trên sổ cá nhân, cách mặt bàn 21 mm                                |
| Window            | Nguồn âm thành phố và hướng đo sáng                                          |

Danh mục ghép cấu hình với đường dẫn GLB và HDR thành `RoomPack` cho `EntranceScene`. Các điểm gắn điều chỉnh đường đi, IK và độ cao ngồi. Giữ lối đi thông thoáng và kiểm tra tầm với trên nhiều rig. Phòng có đường đi rẽ khác hoặc ghế thiếu tay vịn cần motion tương ứng. Hệ thống hiện chưa tự tìm đường hoặc giải va chạm tổng quát.

## Nguồn

- Gỗ và bản đồ pháp tuyến OpenGL 1K từ [Walnut Veneer](https://polyhaven.com/a/walnut_veneer), bản đồ pháp tuyến da từ [Brown Leather](https://polyhaven.com/a/brown_leather), theo [CC0 của Poly Haven](https://polyhaven.com/license). Các tệp nguồn dùng khi dựng nằm trong `scripts/rooms/source`.
- HDR phản xạ dùng lại [Poly Haven Studio](https://polyhaven.com/a/poly_haven_studio) theo giấy phép CC0. Bản dùng trong phòng nằm tại `public/rooms/executive/lighting.hdr`.
- Cảnh thành phố ngoài cửa sổ là ảnh nền do ImageGen tạo riêng. Cảnh này không có hình học từng tòa nhà.

## Kiểm thử

Chạy `bun run test tests/unit/components/avatar-viewer/motions/entrance.test.ts` để kiểm tra các điểm gắn trong GLB và hai tỷ lệ rig. Bài Playwright trong `tests/e2e/avatar-playground.spec.ts` dùng các biến môi trường mô tả trong [Playground](avatar-playground.md) để thử hai tệp VRM cục bộ mà không ghi hình nhân vật.
