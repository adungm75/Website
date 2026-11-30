# ADR 0015: Đồng ý giám sát của người học

- Ngày: 30/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.10, `docs/design.md` mục 3.1, US-40 (US-41 làm tiếp phần phụ huynh)

## Bối cảnh

US-40 yêu cầu: người học chưa đồng ý (hoặc nội dung đồng ý đổi phiên bản) phải qua màn hình đồng ý trước khi vào thi; từ chối thì không thi trực tuyến được; rút lại ở C2 thì từ ca sau camera tắt. Đặc tả chưa nói người đã rút lại có bị hỏi lại không, và camera của một bài được quyết định lúc nào.

## Quyết định

- **Ba trạng thái** (`ConsentService`), chỉ tính bản ghi `ban_than` mới nhất có cùng phiên bản `CONSENT_VERSION`: `chua` (chưa đồng ý phiên bản này), `dong_y`, `da_rut`. Đổi nội dung đồng ý thì tăng `CONSENT_VERSION`, mọi người thành `chua` và được hỏi lại.
- **Chỉ ca có giám sát mới cần đồng ý.** `chua` thì H3 hiện nội dung đồng ý, nút Vào thi tắt và máy chủ trả 409 `CONSENT_REQUIRED` khi vào thi (kiểm sau các điều kiện vào thi khác). Từ chối chỉ là trạng thái trên trang: hiện hướng dẫn liên hệ người dạy để thi trực tiếp, có nút đọc lại để đồng ý. Máy chủ không lưu lần từ chối.
- **Rút lại không chặn việc thi.** Người học đã đọc nội dung, nên `da_rut` vẫn vào thi được nhưng không có camera (đúng tiêu chí 3: "từ ca thi sau camera tắt"). H3 nói rõ điều này và chỉ chỗ đồng ý lại (C2).
- **Camera của một bài được chốt lúc vào thi:** `BAI_THI.dong_y_luc` = thời điểm của đồng ý cho phép camera (`cameraConsentAt`), rỗng nếu không có. Bài có `dong_y_luc` rỗng: `AttemptView.proctoring.camera = 'tat'`, máy chủ bỏ sự kiện 01 đến 03 và từ chối ảnh bằng chứng (403 `NO_CAMERA_CONSENT`). Rút lại giữa bài không đổi bài đang làm. US-41 sẽ cho `cameraConsentAt` trả rỗng khi học sinh dưới 16 tuổi chưa có đồng ý của phụ huynh.
- **Nội dung** (`ConsentText`) nêu mục đích, dữ liệu thu, ai được xem (người dạy của lớp, chính người học, và quản trị viên khi giải quyết khiếu nại, vì quản trị viên xem được ảnh), thời hạn lưu (tới hết học kì), việc MediaPipe xử lý ảnh trên máy nhưng gửi số liệu sử dụng cho Google, và cách rút lại.
- **Mỗi lần đồng ý là một bản ghi mới**; rút lại đặt `rut_luc` cho mọi bản ghi còn hiệu lực. Lịch sử đồng ý vì thế được giữ.

## Hệ quả

- Rút lại đồng ý không dừng việc giám sát trình duyệt, vì đặc tả chỉ nói camera tắt. Nếu sau này muốn rút lại cả giám sát trình duyệt thì người học sẽ không thi trực tuyến được nữa, như lúc từ chối.
- Dữ liệu cũ: các bài tạo trước bản này có `dong_y_luc` rỗng, nên nếu được mở lại thì không dùng camera.
- Test máy chủ và E2E cho người học đồng ý sẵn (`agreeToProctoring`); test riêng của US-40 bắt đầu từ trạng thái chưa đồng ý.
