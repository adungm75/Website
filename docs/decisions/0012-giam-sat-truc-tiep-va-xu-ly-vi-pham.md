# ADR 0012: Giám sát trực tiếp (G8) và thao tác của người dạy

- Ngày: 29/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.8, 8.13, 10.8, mục 9.2 của `docs/design.md`, US-34 đến US-37

## Bối cảnh

G8 phải cập nhật trong dưới 2 giây khi có vi phạm. Người dạy gỡ được vi phạm nhầm, mở lại bài bị dừng và cộng thêm phút. Đặc tả chưa nói cách phát sự kiện, ai được xem, và bộ đếm thay đổi thế nào khi gỡ vi phạm của một bài đã được mở lại.

## Quyết định

- **Ảnh chụp và sự kiện:** `GET /api/sessions/:id/monitor` trả trạng thái mọi người học của lớp. Socket chỉ gửi `monitor:event` có mã (bài, người học, loại, mức), không có tên. Mỗi sự kiện làm trang tải lại ảnh chụp; nhiều sự kiện liền nhau dùng chung một lần tải (`cancelRefetch: false`). Trang còn tự tải lại mỗi 15 giây để bắt những thay đổi không có sự kiện (tín hiệu trở lại).
- **Ai được xem:** chỉ người dạy của lớp hoặc quản trị viên, kiểm qua `SessionsService.get`. Socket chỉ cho vào phòng `session:<id>` sau khi máy chủ kiểm quyền (`monitor:join` trả `{ ok }`). Trang vào lại phòng và tải lại ảnh chụp sau mỗi lần kết nối lại, và hiện dải "Mất kết nối" trong lúc chờ.
- **Phát sự kiện (Observer):** `AttemptsService` báo cho `AttemptObserver` sau khi vào thi và nộp bài (cả tự nộp và hủy ca). `ProctoringService` và `TeacherActionsService` báo vi phạm, dừng bài, mất tín hiệu, thay đổi của người dạy qua `MonitorNotifier`. `MonitorFeed` cài đặt cả hai interface.
- **Danh sách người học:** chỉ gồm thành viên hiện tại của lớp. Người đã bị xóa khỏi lớp giữa ca không còn trên G8, dù bài của họ vẫn còn và vẫn nộp bình thường.
- **Gỡ vi phạm:** chỉ gỡ được vi phạm đang được tính. `so_vi_pham` giảm đúng 1 (không dưới 0) như tiêu chí 1 của US-36, kể cả với bài đã bị dừng: 4 vi phạm được tính, bộ đếm 3, gỡ một thì còn 2; mở lại thì lần vi phạm kế tiếp là báo đỏ chứ chưa dừng bài. Trạng thái bài không đổi khi gỡ. Gỡ được cả vi phạm của bài đã nộp (điểm không đổi), để người dạy làm sạch hồ sơ sau ca thi.
- **Mở lại bài:** chỉ mở lại bài `bi_dung`, khi ca chưa hủy và chưa kết thúc, và người học chưa bắt đầu lượt sau (để không có hai bài đang làm). Bài trở về `dang_lam`, bỏ giờ nộp và điểm (cả điểm từng câu), giữ nguyên câu trả lời và `so_vi_pham`. Hạn nộp mới là hạn cũ cộng số phút thêm; nếu hạn cũ đã qua thì tính từ bây giờ, và khi đó phải cộng ít nhất 1 phút. `phut_cong_them` cộng đúng độ lùi thật của hạn nộp, nên mốc kết thúc ca và mốc xem lại K lùi theo. Tín hiệu sống được tính lại từ lúc mở, để G8 không báo mất kết nối giả.
- **Cộng thêm phút:** chỉ cho bài `dang_lam`, mỗi lần từ 1 đến 120 phút. Trang của người học nhận `attempt:updated` có hạn mới và đồng hồ đổi ngay.
- **Báo người dạy khi không mở G8 (US-37):** ở mức 3 (báo đỏ) và mức 4 (dừng bài), người dạy của lớp nhận một thông báo trong web (chuông, `THONG_BAO`) và thông báo đẩy tới mọi thiết bị đã đăng ký (`DANG_KY_DAY`, thư viện `web-push`, khóa VAPID). Thiếu khóa VAPID thì thông báo đẩy tắt (`DisabledPushSender`, đăng ký bị từ chối 409), còn âm báo và thông báo trong web vẫn có. Việc gửi chạy sau khi vi phạm đã lưu và không bắt sự kiện của người học phải chờ; đăng ký mà dịch vụ đẩy báo đã mất (404, 410) thì bị xóa. Trình duyệt chỉ xin quyền từ một cú bấm "Bật thông báo đẩy"; trên iPhone chưa thêm vào màn hình chính thì trang hướng dẫn "Thêm vào màn hình chính". Service worker (`/sw.js`) chỉ hiện thông báo và mở trang giám sát khi chạm, không lưu bộ nhớ đệm. "Âm báo đỏ" là một tiếng bíp tạo bằng Web Audio khi có báo đỏ hoặc dừng bài, bật sẵn, nhớ theo thiết bị trong `localStorage`. Trình duyệt chỉ cho phát tiếng sau một cú bấm, nên âm thanh được mở khóa ở lần bấm đầu tiên trên trang và khi bấm nút "Âm báo đỏ". Máy chủ chỉ nhận đăng ký của các dịch vụ đẩy của trình duyệt (Google, Mozilla, Apple, Microsoft), vì nó sẽ gửi tới địa chỉ đó ở mỗi lần báo đỏ; đăng ký của tài khoản khác không bị chiếm. Khi mở trang, nếu trình duyệt đã cho phép, trang kiểm tra thiết bị còn đăng ký thật và gửi lại cho máy chủ; người dạy tắt được thông báo đẩy ngay trên G8. Khóa VAPID sai định dạng thì thông báo đẩy tắt từ lúc khởi động.
- **Nguyên tử:** cả ba thao tác chạy trong transaction giữ khóa dòng `bai_thi`, chung cơ chế với máy trạng thái vi phạm. `NHAT_KY` (`violation.dismiss`, `attempt.reopen`, `attempt.extra_time`) được ghi trong cùng transaction đó.

## Hệ quả

- Mỗi sự kiện tốn một lần tải ảnh chụp (khoảng 8 truy vấn) cho mỗi người dạy đang xem. Với lớp khoảng 40 người thì chấp nhận được. Lớp lớn hơn thì nên cập nhật thẻ tại chỗ từ dữ liệu của sự kiện.
- "Sự kiện mới" lúc mở trang chỉ có các vi phạm được tính chưa gỡ (30 cái gần nhất). Việc vào thi và nộp bài chỉ hiện khi trang đang mở lúc chúng xảy ra.
