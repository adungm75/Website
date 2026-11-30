# ADR 0014: Ảnh bằng chứng của vi phạm

- Ngày: 30/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.9, 8.10, `docs/design.md` mục 3.1 và 9, US-39

## Bối cảnh

US-39 yêu cầu: khi camera bật và có vi phạm, một khung hình JPEG (≤ 640 px, ≤ 100 KB) được tải lên và gắn vào vi phạm đó. Người học thấy ảnh của mình ở hộp cảnh báo, trang dừng bài và H5. Người khác (kể cả người dạy không dạy lớp) bị từ chối. Đường dẫn có chữ ký hết hiệu lực sau 10 phút. Đặc tả chưa nói trang biết mã vi phạm từ đâu, chụp lúc nào, và một vi phạm gộp nhiều sự kiện thì giữ ảnh nào.

## Quyết định

- **Trang biết mã vi phạm qua ack:** `proctor:event` được trả lời `{ kept, violationId }`. Ack vẫn không mang số đếm hay mức, nên trang không biết thêm gì về cách đếm. Sự kiện gộp vào vi phạm cũ thì nhận mã của vi phạm đó.
- **Chụp ngay lúc sự kiện:** camera đang cho hình thì mỗi sự kiện (01 đến 03 của camera và cả 04 đến 10 của trình duyệt) chụp một khung trước khi gửi, để ảnh đúng khoảnh khắc. Ảnh vẽ lại trên canvas với cạnh dài tối đa 640 px rồi nén JPEG, hạ chất lượng dần (0,8; 0,6; 0,45; 0,3) tới khi ≤ 100 KB; vẫn quá thì bỏ ảnh. Ảnh gửi qua HTTP dạng thân JPEG trần (`POST /api/attempts/:id/violations/:vid/evidence`).
- **Một ảnh mỗi vi phạm:** máy chủ giữ ảnh đầu tiên (cập nhật có điều kiện `anh_chup IS NULL`), ảnh sau nhận 409. Trang nhớ vi phạm nào đã gửi ảnh; gửi lỗi thì sự kiện sau của cùng vi phạm thử lại.
- **Kiểm tra trên máy chủ:** chỉ chính người học của bài; vi phạm thuộc bài đó; nhận trong 2 phút sau vi phạm theo giờ máy chủ (ảnh của lần thứ 4 tới sau khi bài đã dừng vẫn được nhận); tối đa 100 KB; phải là JPEG (đọc tiêu đề SOF, không giải mã ảnh) và mỗi chiều ≤ 640 px.
- **Lưu trữ:** `EvidenceStore` (adapter). Bản chạy thật ghi vào `<UPLOAD_DIR>/evidence/<bài>/<vi phạm>.jpg`; khóa chỉ gồm mã cuid nên không đi ra ngoài thư mục được. Test dùng bản trong bộ nhớ.
- **Xem ảnh:** `GET /api/evidence/:vid` cho người học của bài, người dạy của lớp hoặc quản trị viên (cùng kiểm tra quyền như trang giám sát), trả `{ url, expiresAt }`. `url` là `/api/evidence/:vid/image?exp=…&sig=…`, chữ ký HMAC-SHA256 của mã và hạn, khóa dẫn xuất từ `BETTER_AUTH_SECRET`, so sánh thời gian hằng. Đường dẫn tự nó là quyền xem trong 10 phút (không cần cookie), để thẻ `<img>` tải được; trình duyệt chỉ được giữ ảnh trong thời gian còn lại (`Cache-Control: private`).
- **Không lộ chữ ký vào log:** log request và log lỗi chỉ ghi đường dẫn, bỏ phần query của `/api/evidence/`.
- **Giao diện:** hộp cảnh báo (mức 2, 3) hiện ảnh khi camera đang bật, hỏi lại vài lần trong khoảng 12 giây vì ảnh có thể tới sau thông báo. Trang dừng bài đọc lại danh sách vài lần cho ảnh của lần thứ 4. H5 có mục "Vi phạm được tính" kèm ảnh. G8 có nút "Xem ảnh" ở từng vi phạm có ảnh, chỉ tải khi bấm.

## Hệ quả

- Ai có đường dẫn (ví dụ được chuyển tiếp) xem được ảnh trong tối đa 10 phút. Chấp nhận được theo HD 8.10, và đường dẫn chỉ cấp cho người có quyền.
- Đổi `BETTER_AUTH_SECRET` làm mọi đường dẫn đang có hết hiệu lực, không ảnh hưởng ảnh đã lưu.
- Ảnh bị xóa khi kì học kết thúc (US-42): `EvidenceService.deleteOfEndedTerms`, mỗi ngày một lần trong vòng lặp nền.
- Mất mạng lúc sự kiện thì sự kiện vẫn được Socket.IO gửi lại, nhưng ảnh có thể mất nếu ack quá 30 giây.
