# Checklist refactor phòng interview

## 1. Bố cục desktop

- [x] Dựng stage trái và cột transcript/camera phải. Đặt Ready và các thao tác trả lời vào dock. Câu hỏi chỉ xuất hiện trong transcript.
- [x] Kiểm tra stage, fallback và dock ở 1440×900 và 1280×720. Kiểm tra câu trả lời dạng text, quyền thiết bị và menu audio/chọn nền bằng các bài kiểm tra của phòng interview.

## 2. Transcript, self-view và màn hình hẹp

Phụ thuộc bước 1. File dự kiến gồm `interview-room.tsx`, `room-transcript.tsx`, `room-self-view.tsx` và `room-controls.tsx`.

- [x] Transcript có vùng cuộn riêng. Camera giữ tỷ lệ 16:9. Browser test xác nhận đóng/mở transcript và resize khi camera bật giữ nguyên video element và stream.
- [x] Kiểm tra tablet dọc và mobile 390×844, 390×667. Transcript thu gọn nằm trên phần trả lời. Kiểm tra mở/rút gọn transcript bằng Enter, mở menu audio bằng Enter và trả focus về nút sau Escape, với reduced motion.

## 3. Hồi quy trước khi bàn giao

Phụ thuộc bước 2. Tận dụng unit/component test và Playwright hiện có.

- [x] Chạy `bun run lint`, `bun run typecheck`, `bun test` và Playwright discovery trong `frontend/`. Bỏ qua production build theo yêu cầu.
- [x] Chạy Playwright với dev server cho room, live, recording, Leave, saved room và 3D environments. Các ca chức năng đạt sau lần chạy lại riêng ca ghi hình và điều hướng. Ca kiểm tra số request tải avatar Recruitment gặp request trùng trên dev server, tái hiện được trên HEAD trước refactor. Ca dùng VRM thật được skip vì thiếu fixture `KAN58_VRM_PATH`.
- [x] Rà screenshot desktop/mobile và git diff để xác nhận giới hạn phạm vi frontend.
