# ADR 0013: AI camera chạy trên trình duyệt

- Ngày: 30/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.9, `docs/design.md` mục 3.2 và 9.2, US-38

## Bối cảnh

US-38 yêu cầu trang thi tự phát hiện ba hành vi qua camera: không thấy mặt quá 3 giây (01), từ 2 khuôn mặt liên tục ít nhất 1 giây (02), quay đầu quá 35° hơn 3 giây (03, chỉ máy tính). AI phải chạy trong Web Worker, không làm đứng giao diện, và không tải gì từ CDN lúc chạy. Đặc tả chưa nói vài điểm: chế độ camera `bat_buoc_may_tinh` và `tuy_chon` khác nhau thế nào trên trang, trình duyệt không chạy được AI thì sao, và cách đo "liên tục".

## Quyết định

- **Thư viện:** `@mediapipe/tasks-vision` 1.2.3 (ghim đúng phiên bản). Face Detector (`blaze_face_short_range`) đếm khuôn mặt. Trên máy tính, Face Landmarker (`numFaces = 2`, có ma trận biến đổi khuôn mặt) cho góc quay đầu của khuôn mặt lớn nhất. Điện thoại không tải Face Landmarker vì không xét 03. Cả hai chạy bằng CPU.
- **Tải tại chỗ:** hai file mô hình (3,9 MB) nằm trong `client/public/models/`. Bộ chạy WebAssembly (bản module ES, 15 MB) lấy từ gói đã cài: plugin Vite `client/build/mediapipe-wasm.ts` phục vụ nó ở `/models/wasm/` khi chạy dev và chép vào `dist/models/wasm/` khi build. Không đưa file 15 MB vào repo, và bộ chạy luôn khớp phiên bản thư viện.
- **Worker:** `proctoring.worker.ts` là module worker. MediaPipe xóa `self.ModuleFactory` sau mỗi tác vụ, còn module ES chỉ chạy một lần, nên `FaceAnalyzer` giữ lại factory và gán lại trước khi tạo tác vụ thứ hai.
- **Luồng khung hình:** `CameraMonitor` phát camera trong một thẻ video ẩn, lấy khung hình bằng `createImageBitmap` và chuyển (transfer) sang worker: 5 khung hình/giây trên máy tính, 2 trên điện thoại. Chỉ gửi khung mới khi worker đã trả lời khung trước, nên máy yếu đọc ít khung hơn chứ không dồn hàng. Chỉ số khuôn mặt và góc quay ra khỏi worker; không nhận dạng danh tính, không lưu điểm mốc.
- **Quy tắc (`CameraRules`, lớp thuần):** mỗi hành vi là một khoảng liên tục, báo một lần, rồi chỉ báo lại sau khi điều kiện đã dứt. Hai khung cách nhau quá 2 giây (trang bị ẩn, máy bận) thì tính lại từ đầu, để trang ẩn không biến thành "không thấy mặt". 03 cần thấy mặt và đọc được góc; góc đúng 35° chưa tính. Góc quay lấy từ ma trận: `atan2(R[0][2], R[2][2])`, không phụ thuộc cúi hay ngẩng.
- **Chế độ camera của ca thi:** `cameraUseOf(proctoring, device)` ở `shared`. `tat` (hoặc ca không giám sát) thì không dùng camera. `tuy_chon` thì người học tự bật ở H3. `bat_buoc_may_tinh` thì bắt buộc trên máy tính, còn trên điện thoại là tùy chọn (HD 8.9: "điện thoại (nếu bật camera)"). Lựa chọn ở H3 nhớ trong `sessionStorage` của thẻ, theo mã ca thi, để H4 và lần tải lại dùng đúng lựa chọn đó.
- **H3:** camera bắt buộc thì mở ngay. Nút Vào thi chỉ bật khi camera đã cho hình. Bị từ chối quyền hoặc không có camera thì hiện cách xử lý và nút Thử lại. Camera cho hình nhưng AI không chạy được trên trình duyệt đó thì vẫn cho vào thi, kèm dòng báo, để máy cũ không bị chặn khỏi bài thi.
- **Máy chủ:** nhận 01 đến 03 cùng đường `proctor:event`, chỉ khi ca dùng camera và loại đó phát hiện được trên thiết bị (`cameraTypesOf`: điện thoại không có 03). Tín hiệu sống mang thêm `cameraOn` và `faces`; máy chủ chưa lưu hai trường này, US-41 dùng cho nhãn "Camera tắt" ở G8.

## Hệ quả

- Máy quá chậm (mỗi khung mất hơn 2 giây) thì mọi khoảng đều bị tính lại ở từng khung, nên không báo được 01 đến 03. Chọn vậy để trang ẩn hay máy bận không bị tính oan.
- Người học tắt hoặc rút camera giữa bài thì trang hiện "Camera đã tắt" và nút Thử lại, nhưng đây không phải vi phạm. Người dạy biết qua `cameraOn` trong tín hiệu sống khi US-41 đưa nhãn "Camera tắt" lên G8.
- Khi triển khai (Bản 7), nếu trang tĩnh có Content-Security-Policy thì phải cho `'wasm-unsafe-eval'` và `worker-src 'self'`, nếu không AI rơi vào trạng thái không chạy được.
- Máy chủ không kiểm chứng được camera có thật sự bật: trang có thể bị sửa để không gửi gì. Phía máy chủ chỉ thấy `cameraOn` trong tín hiệu sống. Đây là giới hạn của giám sát trên trình duyệt (rủi ro 1).
- Trình duyệt tải khoảng 19 MB (bộ chạy và mô hình) lần đầu mở camera; các lần sau lấy từ bộ nhớ đệm.
- Theo mặc định 01 được tính. Ánh sáng kém hoặc camera mờ có thể gây báo động giả; US-42 đo tỉ lệ này bằng video có nhãn.
- E2E dùng camera giả của Chromium phát một khung xám (không có mặt), nên chỉ kiểm được đường đi trọn vẹn và loại 01. Thấy một khuôn mặt, hai khuôn mặt và quay đầu phải thử bằng camera thật hoặc bằng bộ video của US-42.
