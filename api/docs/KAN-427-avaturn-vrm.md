# KAN-427 · Biểu cảm, hướng nhìn và dung lượng VRM

Audit cục bộ `docs/avaturn-vrm-audit.md` · [Profile](../internal/features/inventory/converter/avaturn_profile.json) · [Converter](../internal/features/inventory/converter/avaturn_to_vrm.py) · [Playground](../../frontend/docs/avatar-playground.md)

## Kết quả trên cùng GLB

GLB Avaturn 12.744.092 byte từ storage, Blender 5.2.2 LTS, VRM Add-on 4.10.2. Chạy trong container không có mạng. Mỗi lần xuất bắt đầu từ cùng file nguồn. Không đối chiếu dung lượng giữa hai người khác nhau.

| Đầu ra | Tổng byte | Byte trong buffer view của morph | Accessor sparse |
| --- | ---: | ---: | ---: |
| Converter cũ | 13.420.612 | 8.192.544 | 0 |
| Profile mới, dense | 13.422.088 | 8.192.544 | 0 |
| Profile mới, sparse mặc định | 10.693.344 | 5.431.834 | 263 |

Giảm 2.727.268 byte (20,32%) so với converter cũ. Đây là số đo file trên một GLB. Chưa đo bộ nhớ GPU hoặc thời gian tải mạng. Go Validate chấp nhận cả ba VRM 1.0. Loader three-vrm của Playground hiển thị bản cũ và bản mới cùng lúc. Khi giải mã từng accessor theo mesh, tên morph và thuộc tính, cả 374 mảng POSITION và NORMAL có sai số tuyệt đối lớn nhất bằng 0. Cả 10 material giữ nguyên mô tả và 27 ảnh nhúng có cùng SHA-256 theo từng cặp.

## Biểu cảm và A/B

- Giữ 72 custom expression gồm 15 viseme. Năm nguyên âm vẫn điều khiển đầu, răng và lưỡi với trọng số 1. Profile thay các binding tự suy ra của add-on. Morph phụ thiếu trên một mesh sẽ được bỏ qua ở mesh đó.
- Happy giữ mouthSmile 0,5 và thêm cheekSquint 0,35 cùng eyeSquint 0,12 mỗi bên. Với Happy 0,45, phần má và mắt đóng góp lần lượt 0,1575 và 0,054 trước các accent khác. Director vẫn nhường môi cho lip-sync. Các trọng số này là lựa chọn ban đầu để đánh giá hình ảnh.
- Bốn trục lookAt dùng expression, inputMaxValue 30° và outputScale 1. Avatar cũ tiếp tục dùng hiệu chỉnh trong AvatarDirector.
- Playground chạy 7 clip, audio mẫu và cùng thiết lập A/B. Trên GLB chuyển đổi thật, A và B cùng hiển thị 21.388 triangles, 11 draw calls ở khung mặc định. Kiểm tra cận mặt, vẫy tay, giải thích và chống cằm chưa thấy lỗi mới ở da, tóc, áo hay khớp vai. Không sửa vật liệu hoặc skin weights.
- Hai VRM khác từ storage (13.735.756 và 14.493.572 byte) thiếu GLB đối ứng. Để cô lập biểu cảm và gaze, áp các binding mới lên bản sao cục bộ theo tên node và morph, giữ nguyên dữ liệu nhị phân. Cả hai qua validator và render. Với mẫu có khăn, tay ở sát khăn khi thinking trong cả hai bản. Cần xem chuyển động liên tục nếu muốn kết luận về xuyên mesh. Không dùng hai mẫu này để tính mức tiết kiệm sparse.

## Chạy lại

Từ thư mục api, đặt GLB thử nghiệm bên ngoài Git. Dùng Blender 5.2 có extension đúng phiên bản trong PATH.

```sh
AVATAR_CONVERSION_RUN=1 AVATAR_CONVERSION_FIXTURE="$GLB" go test -count=1 ./internal/features/inventory/...
script=internal/features/inventory/converter/avaturn_to_vrm.py
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$script" -- --input "$GLB" --output "$TMPDIR_AB/sparse.vrm"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$script" -- --input "$GLB" --output "$TMPDIR_AB/dense.vrm" --dense-morphs
```

Đặt GLB và TMPDIR_AB thành đường dẫn tuyệt đối tới file và thư mục thử nghiệm trước khi chạy. Dùng hai file với Playwright theo hướng dẫn Playground. Cờ dense chỉ phục vụ đối chứng khi chạy script. API dùng sparse cho lần chuyển đổi mới sau khi build lại. Không có migration hay ghi đè avatar trong kho.

## Phase 1.5 · Xử lý tự động cho avatar mới

Khi người dùng lưu bản xuất Avaturn T2, [AvatarConversionService.Create](../internal/features/inventory/service/avatar_creation.go) kiểm tra GLB và hạn mức rồi gọi Blender. Script và profile được nhúng vào binary Go. Sau khi add-on ghi VRM, `finish_surfaces` cập nhật JSON của cùng file. Validator đọc kết quả cuối trước khi upload. Nếu chuyển đổi hoặc kiểm tra thất bại, service trả lỗi trước bước upload. Việc mở Playground không tham gia quy trình này.

- **Trong VRM** — Giữ texture gốc, điều chỉnh độ nhám, metallic và cường độ normal theo mesh. Mỗi material nhận `extras.roleCueSurface` với một trong các giá trị `v1:skin`, `v1:eyes`, `v1:hair`, `v1:teeth`, `v1:tongue`. Tên mesh phân biệt lưỡi với răng dù hai material có tên gần giống nhau. Bỏ qua material có vai trò xung đột, trong suốt BLEND (trừ tóc Avaturn), unlit, quần áo và phụ kiện không xác định.
- **Trong RoleCue** — [Loader](../../frontend/src/components/avatar-viewer/load-vrm.ts) đọc các dấu phiên bản do GLTFLoader chuyển vào userData. [Shader](../../frontend/src/components/avatar-viewer/avatar-surfaces.ts) mô phỏng ánh sáng ấm vùng chuyển tiếp trên da, phản xạ theo độ nhám và hướng nhìn, điểm sáng trong mắt và viền tóc. [Đèn](../../frontend/src/components/avatar-viewer/portrait-lights.tsx) dùng chung giữa viewer 3D và Playground. Tóc dạng thẻ trong suốt giữ alpha và nhận shader tóc nhưng không đổ bóng đặc. Camera lấy trung bình độ cao hai xương mắt ở tư thế nghỉ nếu có, giữ nguyên trong lúc phát clip. Đèn chính tạo bóng PCF, đèn phụ và đèn viền theo màu phòng. Trình xem VRM bên ngoài chỉ nhận các thay đổi PBR, biểu cảm, lookAt và sparse trong file.
- **Khi chuyển động** — [AvatarDirector](../../frontend/src/components/avatar-viewer/avatar-director.ts) làm dịu chớp mắt, chuyển hướng nhìn và cử động lông mày. Với profile mới, góc nhỏ giữ đáp ứng 1/30 mỗi độ, chặn ở trọng số 0,4 khi đầu xoay xa. Nụ cười chỉ cộng nhẹ ở mẫu nguyên âm, ưu tiên kênh miệng do giọng nói cung cấp. Không thêm chuyển động miệng trong khoảng lặng. VRM cũ không có profile tiếp tục dùng đường render cũ.

**Đo trên cùng GLB** — 10.693.856 byte, tăng 512 byte so với Phase 1. Khối BIN, 72 custom expression và 263 accessor sparse giữ nguyên. Ở Playground, cùng camera, số draw calls tăng từ 11 lên 18 và số triangles được xử lý mỗi frame từ 21.388 lên 41.480 vì có thêm lượt render bóng. Không tăng số tam giác của model. Đây là phép đo trên một avatar. Cần đo tốc độ trên GPU mục tiêu trước khi kết luận về FPS.

**Triển khai** — Build lại API cùng frontend khi thay profile. Dùng Blender 5.2 và VRM Add-on 4.10.2 như Dockerfile. Khi chạy trực tiếp, đặt AVATAR_BLENDER_BINARY trỏ tới binary tương thích. Lệnh kiểm thử Go ở trên dùng Blender từ PATH. TestAvaturnPipeline dùng service và converter thật, bắt dữ liệu tại ranh giới upload bằng kho giả lập. Dùng KAN58_VRM_PATH trỏ tới VRM mới để chạy avatar-performance-real.spec.ts với Playwright sau khi build frontend theo cấu hình CI. Không tự chuyển đổi lại VRM trong kho.

### Vòng tinh chỉnh sau khi đối chiếu Cycles

- Profile hiện tại dùng hệ số độ nhám và normal lần lượt là 0,98 và 0,92 cho da, 0,96 và 0,88 cho tóc. Normal của mắt giảm còn 0,24. Các hệ số nhân với thông số gốc. Texture và UV không bị ghi lại.
- Happy hiện có mouthSmile 0,62. Relaxed dùng mouthSmile 0,32 và cheekSquint 0,18 mỗi bên. Ở trạng thái nghỉ của phòng, Relaxed 0,2 cho trọng số cười 0,064. Khi có mẫu lip-sync, director chỉ giữ các binding nửa trên mặt của biểu cảm.
- Shader dùng lại nhãn v1. Màu khuếch tán của da được tính riêng theo kênh RGB sau khi áp bóng. Mắt dùng thêm một lần đọc texture để tạo cảm giác chiều sâu theo hướng nhìn khi có cả bản đồ màu và normal. Dải sáng tóc dùng trục V của UV làm hướng sợi gần đúng. Các hiệu ứng này không thêm mesh hay lượt render.
- Mẫu vest xanh được thử bằng bản sao VRM cũ, áp profile theo tên morph và chạy `finish_surfaces` bằng Blender. Khối BIN giữ nguyên. Bản sau tăng 348 byte so với vòng 1.5 đầu trên cùng mẫu vest xanh. Hai vòng đều có 21 draw calls ở khung cận có bóng. Không suy ra tốc độ GPU từ số lượt vẽ này.

Để tạo ảnh tham chiếu tại thư mục api, dùng một VRM Avaturn nội bộ đáng tin cậy có Eye_Mesh và chọn đường dẫn PNG chưa tồn tại. Blender chạy riêng ở chế độ nền. Không gọi Cycles trong luồng upload.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  -P internal/features/inventory/converter/portrait_reference.py -- "$VRM" "$PNG"
```

Ảnh Cycles dùng Happy 0,45, ba đèn diện tích, tán xạ dưới da và lớp phủ mắt. Dùng ảnh để đối chiếu mặt, tóc và hướng sáng. Camera cận, tư thế vai và xử lý màu khác trình duyệt. Giữ ảnh cùng dữ liệu riêng tư ngoài Git.

**Kiểm tra xuất lại qua Blender 5.2.2** — Vì không có GLB gốc của mẫu vest xanh, tách phần mở rộng VRMC_vrm khỏi bản cũ để lấy GLB thử cục bộ. TestRealConversion chạy converter Go, Blender và validator trên GLB này. Tệp xuất bằng cùng script mặc định có 11.717.832 byte, 264 accessor sparse và 72 biểu cảm custom. So với bản thử chỉ thay JSON, material giống nhau và binding theo node, tên morph và trọng số khớp khi làm tròn 5 chữ số thập phân. Cặp Playground cuối dùng VRM cũ 14.493.572 byte và tệp xuất lại 11.717.832 byte. Phép thử không bao gồm xác thực nguồn Avaturn tại API hoặc upload.
