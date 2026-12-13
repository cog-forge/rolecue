# KAN-425 · Tiến độ avatar và phòng phỏng vấn

Bảng này ghi nhận phần đã triển khai trong mã nguồn. Trạng thái phát hành và phê duyệt theo dõi riêng trên [Jira](https://sp26-sep490.atlassian.net/browse/KAN-425).

| Phase | Hạng mục | Kết quả |
| --- | --- | --- |
| 0 · KAN-426 | [Playground](avatar-playground.md) | Có công cụ so sánh hai VRM cùng chuyển động, biểu cảm, khẩu hình và số liệu render. |
| 1 · KAN-427 | [Avaturn → VRM](../../api/docs/KAN-427-avaturn-vrm.md) | Có profile chuyển đổi, kiểm tra đầu ra và tối ưu dữ liệu morph. Một GLB đối chứng cho VRM nhỏ hơn 20,32%. |
| 2 · KAN-428 | Motion | VRMA dùng lại theo bộ xương humanoid. Có hiệu chỉnh tay theo tay nắm, chân trụ, tư thế ngồi và hồ sơ. |
| 3 · KAN-429 | [Executive Prestige](executive-room.md) | Phòng GLB độc lập với avatar. Có bộ dựng Blender, ánh sáng và mốc tương tác. |
| 4 · KAN-430 | [Intro](interview-intro.md) | Đã duyệt hình ảnh trên trang mẫu. Có camera ứng viên, tay và sổ, âm thanh định vị, bỏ qua và giảm chuyển động. |
| 5 · [KAN-431](https://sp26-sep490.atlassian.net/browse/KAN-431) | Phiên phỏng vấn | Đã nối luồng vào phòng. Còn kiểm chứng trọn phiên với dịch vụ thật và thiết bị ghi hình. |
| 6 · KAN-432 | Hiệu năng | Chưa đánh giá mục tiêu 60 FPS trên GPU desktop. |

## Thay avatar hoặc thêm phòng

- Với avatar Avaturn mới, triển khai lại converter trước khi lưu. Bản VRM cũ trong kho giữ nguyên. Kiểm tra khớp humanoid, ngón tay, biểu cảm và khẩu hình trước khi đưa một nguồn VRM khác vào sử dụng.
- Dùng ảnh ý tưởng làm tham chiếu để dựng GLB theo [quy ước phòng](executive-room.md). Giữ đúng đơn vị mét, Y hướng lên, lối vào theo +Z và người ngồi nhìn theo +X. Đặt các mốc cửa, tay nắm, ghế, tay vịn, mắt ứng viên và hướng nhìn. Kiểm tra cả hai tư thế đứng và ngồi trên nhiều tỷ lệ cơ thể.
- Tạo RoomPack, chọn gói đó cho EntranceScene, thêm hình thu nhỏ, ảnh tĩnh, bản dịch và mã phòng trong danh sách ở frontend và API. Hiện chỉ Executive Prestige dùng intro. Lối đi rẽ, cửa trượt hay ghế khác cấu trúc cần điều chỉnh chuyển động và kiểm tra tiếp xúc.

## Kiểm tra Phase 5

Triển khai API chấp nhận `executive-3d` cùng frontend. Chọn Executive Prestige ở bước chuẩn bị. Các phòng đã lưu và mặc định Café giữ nguyên.

1. Tạo phiên luyện tập mới. Kiểm tra intro phát một lần. Khi ngồi ổn định mới mở WebSocket và nhận lời chào của phiên. Bản live không tải hai câu MP3 mẫu. Chỉ sau thao tác sẵn sàng mới sang câu hỏi đầu.
2. Thử nút bỏ qua và Esc trong khi tải, đi bộ và ngồi xuống. Kiểm tra lời chào chỉ phát một lần và thời gian trả lời chưa chạy trong intro.
3. Thử tuyển dụng với camera cấp quyền chậm. Cần thấy thông báo ghi hình trước khi intro chạy. Kiểm tra bản ghi tải lên có cả đoạn mở đầu.
4. Tải lại, tiếp tục phiên cũ, ngắt rồi nối lại mạng. Đối chiếu trạng thái với máy chủ. Không phát lại cảnh vào phòng. Chuyển phòng trong phiên chỉ áp dụng cho lần xem hiện tại.
5. Kiểm tra thiết bị giảm chuyển động, trình duyệt thiếu WebGL, VRM lỗi và mạng chậm. Có giới hạn chờ 26 giây tính cả tải tài nguyên sau khi đủ điều kiện bắt đầu. Kiểm tra trình duyệt chặn tự phát âm thanh riêng với lời chào thật.
