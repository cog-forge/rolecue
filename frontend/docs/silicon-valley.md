# Silicon Valley

![Góc toàn cảnh từ WebGL](images/silicon-valley.webp)

Mở `/dev/room`, chọn **Silicon Valley** rồi chuyển giữa **Ứng viên**, **Toàn cảnh**, **Cửa vào** và **Mặt bàn**. Chọn VRM cục bộ để kiểm tra cửa, bước đi, ghế và động tác viết. Trang này chỉ có trên bản phát triển.

## Dựng lại

Chạy trong thư mục `frontend` với Blender 5.3.1. Lệnh đầu tiên tạo `.cache/silicon-valley/silicon-valley.blend` và GLB tạm. Dùng thêm `--publish` khi muốn thay GLB trong `public`.

```sh
python3 scripts/rooms/pipeline.py build silicon-valley
python3 scripts/rooms/pipeline.py check
bun run test tests/unit/components/avatar-viewer/motions/entrance.test.ts tests/unit/components/avatar-viewer/rooms/daylight.test.ts
```

- [Cảnh Blender](../scripts/rooms/environments/silicon-valley/scene.py) dùng hệ mốc [Executive](executive-room.md). Phòng có 76.743 tam giác, 44 mesh và 27 vật liệu. Bóng tiếp xúc tĩnh được lưu vào màu đỉnh của thảm, bàn, tấm lót và tủ. Chưa bake GI toàn phòng.
- [Ánh sáng và camera](../src/components/avatar-viewer/rooms/styles/silicon-valley.ts) dùng HDR cho phản xạ. Mây làm giảm tối đa 8,5% thành phần nắng trực tiếp. Chế độ giảm chuyển động giữ nguyên độ sáng và dừng chuyển động lá. Khung xem phòng trống chỉ vẽ khi cần. Dùng chế độ phát để duyệt chuyển động.
- [Ảnh dự phòng](../public/rooms/silicon-valley/still.webp) chụp từ canvas WebGL ở góc ứng viên 1440 × 810. Ảnh thu nhỏ 320 × 180 dùng góc toàn cảnh. Chụp lại cả hai khi sửa thiết kế, tháo VRM trước khi chụp.
- Mã lưu trong thiết lập là `silicon-valley-3d`. Triển khai frontend và API cùng phiên bản danh mục để cho phép lưu phòng mới.

## Nguồn tài nguyên

[White Oak Veneer](https://polyhaven.com/a/white_oak_veneer) cung cấp màu nền, pháp tuyến OpenGL và độ nhám 1K. [Studio Garden](https://polyhaven.com/a/studio_garden) cung cấp HDRI 1K. Da dùng lại bản đồ pháp tuyến [Brown Leather](https://polyhaven.com/a/brown_leather) của Executive. Cả ba theo [CC0 của Poly Haven](https://polyhaven.com/license).

Cảnh ngoài cửa kính là ảnh toàn cảnh tạo bằng ImageGen, gắn lên mặt phẳng phát sáng phía sau lan can 3D. Cây trong phòng, bàn ghế, đèn, vách, bảng công việc và phụ kiện là hình học Blender.
