# Executive Prestige và template phòng phỏng vấn

## Duyệt phòng

Trong môi trường phát triển, mở [phòng mẫu](/dev/room). Xem [cảnh vào phòng](interview-intro.md) để biết các mốc.

## Tạo lại phòng

Phòng là mã Python. Blender tính sẵn ánh sáng và ghi thành tệp cho trình duyệt.

| Tệp trong `public/rooms/<mã phòng>/` | Nội dung                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `room.glb`                           | Hình học và vật liệu, có bộ UV thứ hai cho ánh sáng                      |
| `light.webp`                         | Ánh sáng rơi trên từng bề mặt, bake bằng Cycles                          |
| `lighting.hdr`                       | Những gì khuôn mặt người phỏng vấn nhìn thấy: chiếu sáng da, phản xạ mắt |
| `still.webp`, `thumb.webp`           | Ảnh dự phòng và ảnh thu nhỏ, chụp từ WebGL khi chưa có avatar            |

Cần Python 3.13. Không cần màn hình hay GPU. Chạy từ thư mục `frontend`:

```sh
python3.13 -m venv .cache/blender && .cache/blender/bin/pip install bpy==5.3.1 pillow
.cache/blender/bin/python scripts/rooms/pipeline.py build executive --look    # 4 ảnh xem nhanh, khoảng 1 phút
.cache/blender/bin/python scripts/rooms/pipeline.py build executive           # bản nháp trong .cache/executive
.cache/blender/bin/python scripts/rooms/pipeline.py build executive --publish # bản đầy đủ, 15 đến 25 phút với 4 nhân
```

- `scripts/rooms/environments/executive/scene.py` dựng kiến trúc, nội thất và đèn. `scripts/rooms/builder.py` cung cấp hình khối, vật liệu và mốc. `scripts/rooms/light.py` trải UV, bake, khử nhiễu và xuất tệp.
- `builder.weight` cho biết phần light map mà các khối tiếp theo nhận được. Đặt cao cho những gì ứng viên nhìn lâu, thấp cho những gì chỉ đi ngang qua.
- Mặt cong phải là một mảnh liền (`pipe`, `cushion`, hoặc `mesh` với `smooth=True`). Các mặt rời sẽ có đường nối trong light map.
- Cửa, tay nắm và cây là các đối tượng riêng vì chúng chuyển động. Mọi thứ còn lại gộp thành một.
- Trong trình duyệt, chỉ người phỏng vấn được chiếu sáng trực tiếp. `src/components/avatar-viewer/rooms/styles/executive.ts` khai báo đèn cửa sổ, đèn viền và màu bóng tay trên bàn. `rooms/baked-light.ts` gắn light map.

## Tạo phòng mới

Chạy từ `frontend`. Ví dụ dưới đây dùng mã `silicon-valley`. Thư mục và ID cần ổn định vì các thiết lập đã lưu dùng ID `silicon-valley-3d`.

```sh
python3 scripts/rooms/pipeline.py new silicon-valley "Silicon Valley"
.cache/blender/bin/python scripts/rooms/pipeline.py build silicon-valley --look
```

1. Lệnh `new` chép thiết kế Executive làm bản nháp. Thay kiến trúc, nội thất, vật liệu và đèn trong `scene.py`, đèn cho người phỏng vấn trong `styles/silicon-valley.ts`. Giữ các mốc trong `builder.ANCHOR_DEFAULTS`: bàn, ghế và cửa có cùng vị trí trong mọi phòng, vì tay người phỏng vấn đặt trên bàn và đường đi của ứng viên dựa vào chúng.
2. Xem nhanh bằng `--look`, rồi dùng `--publish`. Chụp `still.webp` (1600 × 900) và `thumb.webp` (640 × 360) từ trang mẫu khi chưa có avatar.
3. Đổi `enabled` thành `true` trong `scripts/rooms/environments/silicon-valley/room.json` rồi chạy các lệnh bên dưới. `sync` tạo lại `room-backgrounds.ts` và `api/internal/features/interviewsetup/domain/environments_generated.go`. Giữ cả hai tệp trong cùng thay đổi với asset và nguồn. Phòng tắt không xuất hiện trong danh mục.
4. Trước khi triển khai, chọn phòng trong `/dev/room` và duyệt với ít nhất hai VRM. Kiểm tra cảnh vào phòng, tay trên bàn, vị trí viết, ánh sáng, ảnh dự phòng và FPS. Nếu cần loại khỏi danh mục, tắt `enabled` và chạy lại `sync`.

```sh
python3 scripts/rooms/pipeline.py sync
python3 scripts/rooms/pipeline.py check
python3 -m unittest discover -s scripts/rooms
bun run test tests/unit/components/avatar-viewer/intro
```

CI kiểm tra cấu trúc GLB, mốc, định dạng đầu tệp HDR/WebP và độ đồng bộ danh mục. Kiểm thử chuyển động chạy trên từng phòng đã bật. Những bước này chưa đánh giá hình ảnh, va chạm toàn cảnh hoặc hiệu năng GPU.

Khi có nhiều phòng, phiên phỏng vấn đọc thiết lập hiện tại của hồ sơ luyện tập hoặc đơn ứng tuyển. Phiên mở lại có thể dùng phòng mới nếu người dùng đã đổi thiết lập. Khi thiếu thiết lập, mã phòng cũ hoặc truy vấn gặp lỗi, ứng dụng dùng Executive.

## Quy ước tương tác

Dùng mét, trục +Y hướng lên sau khi xuất glTF. Ứng viên đi vào theo +Z, người phỏng vấn ngồi quay mặt về +X. Dùng các Empty sau, giữ nguyên tên khi xuất. Đặt các điểm trong hệ tọa độ phòng, không xoay hoặc đổi tỷ lệ node gốc. Cửa có pivot thẳng đứng, không xoay khi đóng.

| Node              | Vị trí                                                    |
| ----------------- | --------------------------------------------------------- |
| Spawn             | Điểm trên sàn hành lang                                   |
| Door              | Bản lề, cha của cánh cửa và Lever. Cửa mở vào trong phòng |
| Lever             | Trục tay nắm trong hệ tọa độ của Door, xoay quanh +Z      |
| Handle            | Điểm cầm trong hệ tọa độ của Lever                        |
| Seat              | Mặt đệm của người phỏng vấn                               |
| ArmLeft, ArmRight | Mặt trên tay vịn                                          |
| Candidate, Focus  | Mắt ứng viên khi ngồi và điểm nhìn                        |
| Chair             | Gốc ở (0, 0, 0)                                           |
| DeskFocus         | Sổ của ứng viên                                           |
| Window            | Nguồn âm thành phố                                        |
| Light             | Thuộc tính `peak`: độ sáng lớn nhất của light map         |

Danh mục ghép cấu hình với đường dẫn tệp thành `RoomPack` cho `RoomScene`.

## Nguồn

- Gỗ từ [White Oak Veneer](https://polyhaven.com/a/white_oak_veneer), bản đồ pháp tuyến da từ [Brown Leather](https://polyhaven.com/a/brown_leather), theo [CC0 của Poly Haven](https://polyhaven.com/license). Các tệp nguồn nằm trong `scripts/rooms/source`.
- Thành phố ngoài cửa sổ (`morning.webp`) và tranh ở hành lang (`painting.webp`) là ảnh tạo riêng cho RoleCue.

## Kiểm thử

Chạy `bun run test tests/unit/components/avatar-viewer/intro` để kiểm tra các điểm gắn trong GLB và hai tỷ lệ rig. Bài Playwright trong `tests/e2e/avatar-playground.spec.ts` dùng các biến môi trường mô tả trong [Playground](avatar-playground.md) để thử hai tệp VRM cục bộ mà không ghi hình nhân vật.
