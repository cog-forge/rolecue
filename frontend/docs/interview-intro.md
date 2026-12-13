# KAN-430 · Góc nhìn ứng viên

Mở [Executive Prestige](/dev/room) trong môi trường phát triển, chọn VRM cục bộ rồi nhấn **Bắt đầu phỏng vấn**. Trình duyệt đọc tệp trên máy. Trang không tạo phiên, ghi hình, gọi TTS hay chạy bộ đếm trả lời. Đeo tai nghe để kiểm tra vị trí âm thanh.

## Duyệt cảnh

Ứng viên đã ngồi khi cảnh bắt đầu. Di chuột trong cảnh để nhìn quanh, đưa chuột ra ngoài hoặc ngừng di chuột 2,6 giây để trở về góc tự động. Chọn **Storyboard** để dừng ở một trong bảy mốc dưới đây hoặc tua theo bước 0,1 giây. Tua chỉ đặt tư thế, không phát bù âm thanh. **Phát lại** chạy từ đầu. **Bỏ qua** hoặc Esc đưa cả cảnh về giây 16. **Ghi chú** cho xem thử cảnh viết hai dòng sau khi ngồi.

| Giây | Kiểm tra                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------- |
| 1,4  | Mắt nhìn xuống sổ. Tắt **Tay và sổ** để so sánh.                                                        |
| 3,2  | Tiếng chốt cửa xuất hiện trước khi mắt và đầu xoay sang phải.                                           |
| 6,4  | Camera dõi theo mặt. Tiếng giày đi từ cửa về bàn.                                                       |
| 10,1 | Người phỏng vấn vẫy tay, cười và nói “Hello!” trong lúc đứng.                                           |
| 12,3 | Liếc xuống ghế, giữ thẳng cổ và đỡ hồ sơ trước thân áo.                                                 |
| 13,3 | Hạ người ở tốc độ gốc của clip, không xoắn cổ hay đẩy hồ sơ vào ngực.                                   |
| 16   | Ghế đã ổn định, cửa đóng, camera nhìn đối diện. Sau đó phát “It's nice to meet you. Let's get started.” |

**Tiêu chuẩn** dùng bóng động và ánh sáng HDR. **Tiết kiệm** hạ độ phân giải, tắt khử răng cưa và bản đồ bóng động. **Cao** thêm hiệu ứng độ sâu trường ảnh. Cả ba dùng bóng tiếp xúc tĩnh đã có trong phòng. Chế độ giảm chuyển động mặc định theo hệ điều hành, đi thẳng đến góc ngồi cố định, bỏ DOF, hô hấp, di chuột và chuyển sáng. Chuyển tab tạm dừng cảnh. Nhấn **Tiếp tục** khi quay lại.

## Tích hợp

- `intro/director.ts` điều phối một đồng hồ. Mốc tương tác trong `intro/timeline.ts` theo thời gian của clip 30 FPS, riêng lời chào theo thời gian intro. Cập nhật mốc chân cùng `motions/entrance.ts` nếu thay clip. Đường đi vẫn theo trục +Z của [phòng](executive-room.md).
- Camera bám hướng nhìn từ Candidate. Chair, Window và DeskFocus là mốc tùy chọn. Tạo lại phòng và bàn tay bằng Blender 5.3.1 với `blender -b --factory-startup -P scripts/rooms/executive.py` và `blender -b --factory-startup -P scripts/rooms/hand.py`.
- Âm nền và âm tương tác được tổng hợp bằng Web Audio. Hai MP3 mẫu tạo ngoại tuyến bằng Piper với [Bryce medium](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/bryce/medium). Hai câu thoại có mốc khẩu hình riêng trong `intro/greeting.ts`, chạy theo đồng hồ Web Audio. Cập nhật các mốc này khi thay MP3. Avatar thiếu bộ khẩu hình dùng biên độ âm thanh. Không có Web Audio hoặc thiếu MP3 vẫn xem được cảnh. Thiếu bàn tay thì bỏ lớp vật thể của ứng viên. Nếu VRM lỗi, chọn lại tệp. Nếu mất WebGL, quay lại phòng mẫu.
- [KAN-431](avatar-enhancement.md) dùng chung cảnh trong phòng Executive Prestige. Khi ngồi hoặc bỏ qua, phòng mở kết nối để nhận lời chào của phiên. Hai câu MP3 chỉ dùng ở trang mẫu.
- Chạy `bun run test tests/unit/components/avatar-viewer`. Bài Playwright trong `tests/e2e/avatar-playground.spec.ts` dùng `PLAYGROUND_DEV_URL` và `PLAYGROUND_VRM_A` như [hướng dẫn Playground](avatar-playground.md). Không đưa VRM hay ảnh chụp cá nhân vào Git.
