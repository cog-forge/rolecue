# Refactor layout phòng interview

Ảnh 2 là tham chiếu bố cục. Trên desktop, stage bên trái là điểm nhìn chính. Cột bên phải gom Live transcript và camera self-view thành một cụm, để nội dung transcript dễ quét và có chỗ cuộn riêng. Header dùng chung cho loại phiên, tiến độ, trạng thái ghi hình và Leave. Tỷ lệ 70/30 là điểm khởi đầu ở desktop. Ở laptop, ưu tiên bề rộng đọc được cho transcript và đủ chỗ cho nội dung trả lời trong stage. Dùng các bề mặt trung tính, viền nhẹ và độ tương phản đủ đọc theo [RoleCue DESIGN.md](https://github.com/cog-forge/role-cue-design/blob/HEAD/DESIGN.md#5-density-and-runtime-principles).

## Phạm vi

- Giữ thay đổi trong giao diện phòng interview của `frontend/src/features/interview/components/`. Tái sử dụng các component và props hiện có.
- Giữ nguyên session, state machine, API/WebSocket, audio playback, cách gửi câu trả lời, vòng đời thiết bị, ghi hình recruitment, upload và điều hướng report. Giữ nguyên cách chọn room, quyền tải avatar và fallback/retry khi avatar hoặc 3D room lỗi.
- Các thay đổi hành vi giao diện gồm giới hạn backdrop/canvas trong stage, căn avatar theo stage và cách mở/đóng transcript. Camera self-view vẫn hiển thị khi đóng transcript, dùng đúng stream hiện tại. Việc đổi kích thước hoặc đóng/mở transcript cần giữ nguyên instance của canvas, video và trình nhập câu trả lời.
- Phạm vi màn hình là room dùng chung cho Practice và Recruitment. Trên màn hình hẹp, transcript thu gọn có một hàng riêng để khỏi bị phần trả lời che. Nút mở rộng dùng panel phủ lên vùng nội dung với dock vẫn truy cập được. Lỗi tải avatar trong ảnh 1 vẫn dùng thông báo và nút thử lại hiện có.

## Điểm tích hợp

- [interview-room.tsx](../src/features/interview/components/interview-room.tsx) đã nối dữ liệu, các hooks và các handler. Grid quản lý stage và cột phụ. Live transcript hiển thị câu hỏi tại một chỗ. [Avatar viewer](../src/components/avatar-viewer/avatar-viewer.tsx) dùng vùng stage mới để căn phần loading và fallback.
- [room-transcript.tsx](../src/features/interview/components/room-transcript.tsx) có `MessageScroller` và hành vi expand/reduce. Đặt vùng này trong cột có chiều cao hữu hạn để chỉ phần tin nhắn cuộn. Giữ nhãn, thứ tự và quy tắc hiển thị transcript theo loại phiên.
- [room-self-view.tsx](../src/features/interview/components/room-self-view.tsx) gắn stream qua `video.srcObject`. Đổi vị trí bằng layout, giữ tỷ lệ 16:9 và cách nối stream.
- [room-controls.tsx](../src/features/interview/components/room-controls.tsx) gom thiết bị, Ready và các thao tác trả lời trong cùng một thanh điều khiển. Ô nhập chỉ mở theo yêu cầu, thông báo hiện khi cần thao tác hoặc báo trạng thái.

## Thứ tự triển khai

1. Dựng grid desktop và chuyển các component hiện có vào đúng vùng. Kiểm tra màn giới thiệu, câu hỏi dài, trạng thái nhập câu trả lời và fallback.
2. Hoàn thiện cột transcript/camera và cách co giãn. Khi transcript đóng, thu hẹp cột bên phải về bề rộng của self-view và trả không gian dư cho stage. Với viewport dưới 1024 px, xếp transcript thu gọn vào một hàng và giữ thao tác mở rộng, self-view nhỏ và dock theo safe area.
3. Chạy kiểm tra hồi quy cho Practice và Recruitment, rồi rà lại diff để xác nhận thay đổi chỉ nằm trong phạm vi frontend.

Tiêu chí hoàn thành và lệnh kiểm tra nằm trong [checklist triển khai](todo.md).
