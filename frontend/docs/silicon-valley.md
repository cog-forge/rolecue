# Silicon Valley

![Góc toàn cảnh từ WebGL](images/silicon-valley.webp)

Mở `/dev/room` rồi chọn **Silicon Valley**. Trang này chỉ có trên bản phát triển.

- [Cảnh Blender](../scripts/rooms/environments/silicon-valley/scene.py) dùng chung mốc, cách dựng và ánh sáng bake sẵn với [Executive](executive-room.md).
- [Đèn cho người phỏng vấn](../src/components/avatar-viewer/rooms/styles/silicon-valley.ts).
- Mã lưu trong thiết lập là `silicon-valley-3d`. Triển khai frontend và API cùng phiên bản danh mục để cho phép lưu phòng mới.

## Nguồn tài nguyên

[White Oak Veneer](https://polyhaven.com/a/white_oak_veneer) cung cấp màu nền, pháp tuyến OpenGL và độ nhám 1K. Da dùng lại bản đồ pháp tuyến [Brown Leather](https://polyhaven.com/a/brown_leather) của Executive. Cả hai theo [CC0 của Poly Haven](https://polyhaven.com/license).

Cảnh ngoài cửa kính là ảnh toàn cảnh tạo bằng ImageGen, gắn lên mặt cong phía sau lan can 3D. Cây trong phòng, bàn ghế, đèn, vách, bảng công việc và phụ kiện là hình học Blender.
