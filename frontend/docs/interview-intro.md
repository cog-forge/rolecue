# Góc nhìn ứng viên

Người phỏng vấn đã ngồi sẵn. Ứng viên đứng ngoài hành lang, nhấn tay nắm, mở cửa, đi đến ghế và ngồi xuống. Cảnh dài 8,4 giây, dùng chung cho mọi phòng.

## Duyệt cảnh

Mở [phòng mẫu](/dev/room) trong môi trường phát triển, chọn phòng và một VRM trên máy. Trang không tạo phiên, ghi hình hay gọi TTS. Bản production trả 404.

| Giây | Kiểm tra                                                            |
| ---- | ------------------------------------------------------------------- |
| 0,4  | Đứng trước cửa, thấy tranh, tay nắm và phòng sáng qua ô kính.       |
| 1,45 | Tay trái nắm tay nắm rồi nhấn xuống.                                |
| 2,5  | Cánh cửa mở vào trong. Người phỏng vấn ngừng ghi chép và ngước lên. |
| 3,7  | Người phỏng vấn gật đầu, giơ tay chào. Cửa tự khép lại phía sau.    |
| 5,2  | Đi vòng qua cạnh bàn. Người phỏng vấn đưa tay mời ngồi.             |
| 6,6  | Mắt nhìn xuống bàn trong lúc ngồi, hai tay đặt cạnh sổ.             |
| 8,4  | Nhìn thẳng người phỏng vấn, tiêu cự 36°.                            |

**Nói**, **Nghe**, **Ghi chú** và **Tạm biệt** cho xem từng trạng thái sau khi ngồi. **Gần mặt** dùng ống kính 27°.

## Mã nguồn

- `intro/timeline.ts` giữ mọi mốc thời gian: cửa, tay nắm, tay, âm thanh. `intro/walk.ts` tính vị trí mắt, hướng nhìn và tiêu cự. `intro/director.ts` là đồng hồ duy nhất. `intro/room-scene.tsx` ghép phòng, người phỏng vấn, bút và tay ứng viên.
- `intro/live-room.tsx` nối cảnh với phiên thật. Khi ngồi xong hoặc bỏ qua, phòng mở kết nối và nhận lời chào của phiên. Nút bỏ qua và Esc luôn dùng được. Chế độ giảm chuyển động bắt đầu ngay ở ghế.
- `scripts/rooms/hand.py` tạo bàn tay trong `public/intro/hand.glb`, có shape key `Grip` để khép các ngón quanh tay nắm. Tay phải là bản lật của tay trái. Thiếu tệp này thì cảnh vẫn chạy, chỉ không có tay.
- Âm thanh được tổng hợp bằng Web Audio trong `intro/audio.ts`. Thiếu Web Audio thì cảnh vẫn chạy.
- Khi phiên kết thúc, người phỏng vấn gật đầu và vẫy tay tại chỗ.

Chạy `bun run test tests/unit/components/avatar-viewer`. Bài test đi hết đường vào trên từng phòng đã bật, kiểm tra không đâm vào khung cửa hay bàn.
