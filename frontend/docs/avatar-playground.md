# Avatar Playground · KAN-426

Mở `/dev/avatar-playground` trên origin đăng nhập của môi trường dev. Bản production trả 404 cho cả trang và đường đọc model. Tài khoản cần có ít nhất một avatar trong kho. Với một avatar, cả hai khung cùng tải model đó.

## So sánh

1. Chọn hai avatar hoặc chọn cùng một avatar rồi sao chép A → B. Chờ cả hai khung có số liệu. Camera mặc định dùng framing desktop của phòng phỏng vấn, đèn studio ấm và Happy 0,45 theo [audit](../../docs/avaturn-vrm-audit.md). Không có HDR phòng.
2. Chọn clip để khởi động lại hai director cùng lúc. Idle và listen chạy lặp. Với thinking, thử **Hạ tay** giữa chừng và khi tay đã chạm cằm rồi chọn **Đưa tay lên**. Chọn lại một gesture để xem lần nữa. Dùng zoom để quan sát mắt và miệng.
3. Thay một thông số ở B. Khi phát mẫu đếm, hai bên dùng chung kết quả phân tích wLipSync hoặc amplitude. Trạng thái nói tạm thay listen và thinking. Happy theo quy tắc phối khẩu hình của director. Nhướng mày và nâng má cộng vào các morph tương ứng nếu VRM hỗ trợ.
4. Đọc FPS và thời gian trung bình mỗi khung hình trong cửa sổ ít nhất 750 ms. Hai canvas chia sẻ tài nguyên máy. Triangles và draw calls lấy từ frame đã render, có thể khác tổng hình học trong file. Giữ nguyên kích thước cửa sổ, thiết bị và mức zoom khi so sánh.

## Chuyển động toàn thân · KAN-428

Xem [Executive Prestige](executive-room.md) để duyệt phòng độc lập hoặc thay avatar từ máy.

Chọn **Toàn thân** để tải `entrance.vrma`. Hai khung dùng chung đồng hồ. Chọn mốc để tạm dừng,
kéo thanh thời gian để kiểm tra tiếp xúc rồi phát tiếp. Thử với hai avatar khác tỷ lệ.

- **Mở cửa** — kiểm tra bàn tay theo tay nắm ở frame 17–37.
- **Bước đi**, **Dừng lại**, **Xoay người** — dùng lưới sàn kiểm tra chân trụ.
- **Vẫy chào**, **Ngồi xuống**, **Ngồi phỏng vấn** — xem tay trái đỡ hồ sơ, tay phải đặt trên tay vịn, đầu giữ thẳng và đoạn
  ngồi lặp từ frame 433 đến 497 ở 30 FPS.

Cửa và ghế là hình đơn giản dùng để thử tương tác. Bản này chỉ phát intro trong Playground.
Phòng phỏng vấn dùng director với Thinking mới. Xem [nguồn chuyển động](../public/motions/CREDITS.md)
để tạo lại clip. Khi đổi thời lượng hoặc thứ tự clip, cập nhật mốc thời gian và khoảng khóa chân
trong `motions/entrance.ts`, rồi chạy lại `bun run test tests/unit/components/avatar-viewer`.

## Quyền đọc và kiểm thử

API kho xác thực bằng phiên hiện tại. Vì CORS của storage giới hạn origin, trình duyệt lấy VRM qua GET cùng origin tại `/dev/avatar-playground/model/[id]`. Handler dev chỉ nhận UUID, xin grant từ API kho và đọc file bằng URL ký sẵn. Không cần credential S3 trong frontend. Không ghi model vào repo.

Sau khi build, chạy `bun run test:e2e avatar-playground.spec.ts` để kiểm tra production. Để kiểm tra render, chạy thêm dev server và đặt ba biến cho cùng lệnh Playwright. Dùng origin không có dấu gạch chéo cuối cho `PLAYGROUND_DEV_URL` và hai đường dẫn file cục bộ cho `PLAYGROUND_VRM_A`, `PLAYGROUND_VRM_B`. Bài test mô phỏng phiên, danh sách kho và phản hồi nhị phân của handler. Unit test kiểm tra việc cấp quyền và tách cookie.

Mẫu [count.mp3](../public/lipsync/count.mp3) ghép và chuyển mã từ các bản ghi 1 đến 5, giọng Jackson, lượt 0 của [Free Spoken Digit Dataset](https://github.com/Jakobovski/free-spoken-digit-dataset/tree/master/recordings). Bản ghép được phân phối theo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Cặp trước và sau khi chuyển đổi

Trong môi trường dev, đặt hai file `before.vrm` và `after.vrm` vào `frontend/.cache/avatar-playground/<UUID người dùng>/`. Đăng nhập bằng tài khoản tương ứng rồi mở `/dev/avatar-playground?compare=1`. Hai khung mở ở tư thế tĩnh với zoom 1,8× để so da, mắt, môi và bóng đổ trước khi chạy clip. Nút Đặt lại khôi phục mức zoom này cho cả hai bên. Server lấy UUID từ phiên Go đã xác thực. Chế độ này đọc file cục bộ, không ghi vào kho và không thay đổi trang chọn avatar mặc định.

### So sánh biểu cảm nghỉ

Nhấn **Biểu cảm lúc nghỉ** để tạm dừng âm thanh và chuyển động, đặt cả hai khung về idle với Relaxed 0,2 như trong phòng phỏng vấn. Mức zoom và đèn giữ nguyên. Nút **Đặt lại** đưa các thanh trượt về mặc định, gồm Happy 0,45 và Relaxed 0. Để đối chiếu với Cycles, xem [hướng dẫn render](../../api/docs/KAN-427-avaturn-vrm.md#vòng-tinh-chỉnh-sau-khi-đối-chiếu-cycles).
