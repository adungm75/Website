# Rủi ro cần theo dõi

Nguồn: `HUONG_DAN_XAY_DUNG.md` mục 17 (rủi ro 1–13) và các rủi ro phát hiện khi làm (từ 14). Rà lại ở cuối mỗi bản.

Mức: C = cao, T = trung bình, Th = thấp.

| # | Rủi ro | Khả năng | Ảnh hưởng | Biện pháp | Trạng thái |
|---|---|:---:|:---:|---|---|
| 1 | AI camera báo nhầm → dừng oan | T | C | Mặc định không tính 01, 03; lần 3 báo đỏ; gỡ vi phạm, mở lại bài | Theo dõi (Bản 4, 5) |
| 2 | Lộ đề qua ảnh chụp | T | T | Tính chụp màn hình khi bắt được; xáo trộn từng người; rút câu ngẫu nhiên | Theo dõi (Bản 2, 4) |
| 3 | Quyền riêng tư, nhất là học sinh dưới 16 tuổi, và nội dung gửi AI | T | C | Đồng ý trước khi thi (có phụ huynh); chỉ lưu ảnh vi phạm; không gửi dữ liệu người học cho AI | Theo dõi (Bản 5, 6) |
| 4 | Khối lượng lớn khi làm một mình | C | C | Ưu tiên Bản 0–4; thu gọn 6–7 nếu thiếu thời gian | Đang xảy ra: theo dõi velocity ở `retro.md` |
| 5 | Mã thiếu trường hợp biên | T | T | Test trước; review mã; E2E | Áp dụng từ Bản 0 |
| 6 | Trường chặn đăng nhập Microsoft | T | T | Hỏi phòng CNTT sớm; dự phòng email trường | Chờ người dùng hỏi phòng CNTT |
| 7 | Nhà cung cấp AI đổi mô hình, hết hạn mức, viết tiếng Việt kém | T | T | Adapter, nhà dự phòng, Mock, thử 2–3 mô hình cùng bộ prompt | Theo dõi (Bản 6) |
| 8 | Cuộc gọi, thông báo làm trang bị ẩn trên điện thoại | C | T | Gộp sự kiện; dặn bật Không làm phiền ở H3; người dạy xem lại trước khi xử lý | Theo dõi (Bản 4) |
| 9 | Mất mạng khi làm bài | C | C | Lưu cục bộ, tự đồng bộ; không tính vi phạm | Theo dõi (Bản 3) |
| 10 | Triển khai VPS lỗi sát ngày bảo vệ | T | C | Triển khai thử sớm; bản chạy cục bộ và video demo dự phòng | Theo dõi (Bản 7) |
| 11 | File đề sai định dạng, nhận nhầm đáp án | T | T | Quy ước rõ, file mẫu, báo lỗi theo dòng, bắt buộc xem trước | Theo dõi (Bản 6) |
| 12 | Ca thi mở sai giờ hoặc bài không tự nộp | Th | C | Trạng thái suy ra từ giờ máy chủ; vòng lặp idempotent; test đồng hồ giả | Nền đã có: `Clock`, kiểm tra lưu giờ UTC (Bản 0) |
| 13 | Thông báo đẩy không tới iPhone | T | Th | Hướng dẫn thêm vào màn hình chính (iOS 16.4+); dự phòng âm báo và thông báo trong web | Theo dõi (Bản 4) |
| 14 | Docker, Caddy và CI viết ra nhưng **chưa chạy thử** vì máy phát triển không có Docker và chưa có repo GitHub | C | C | Giữ file đơn giản; ghi rõ "chưa kiểm thử"; kiểm thử ngay khi người dùng cài Docker Desktop và đẩy lên GitHub; `dev.cmd` là đường chạy đã kiểm chứng | Mở từ Bản 0 |
| 15 | Smart App Control chặn WebKit của Playwright nên giả lập iPhone trên máy phát triển chạy bằng Chromium, không phải WebKit thật | C | T | `E2E_WEBKIT=off` trên máy này; CI Linux chạy WebKit thật; kiểm tra Safari bằng iPhone thật theo checklist | Mở từ Bản 0 |
| 16 | Nhiều thư viện vừa lên bản lớn (TypeScript 7, Prisma 8-rc, React Router 8, Vite 8, Vitest 5): tài liệu và ví dụ còn ít, dễ dùng sai API | T | T | Chốt phiên bản theo peer dependency (ADR 0001); đọc định nghĩa kiểu trong `node_modules` thay vì đoán; lockfile cố định phiên bản | Theo dõi mỗi khi thêm thư viện |
| 17 | Công cụ portable trong `.tools/` bị xóa hoặc người khác tải repo về không có sẵn | Th | T | `PROGRESS.md` ghi cách dựng lại; repo vẫn chạy được theo đường chuẩn (Node.js cài sẵn + Docker) | Mở từ Bản 0 |
| 18 | Bản 1: bộ đếm lần sai không nguyên tử (nhiều yêu cầu song song có thể vượt 5 lần thử) và chưa giới hạn số lần gửi mã qua email hoặc SMS (có thể bị dùng để gửi thư hàng loạt) | T | T | Giới hạn gửi mã theo người nhận và theo IP (cần `trust proxy`) ở Bản 7; thêm test gửi song song khi làm; bộ đếm trong bộ nhớ chỉ đúng với một máy chủ (ADR 0006) | Mở từ Bản 1 |
| 19 | Bản 1: đăng ký bằng số điện thoại tạo người dùng và phiên trước khi đặt mật khẩu; `changeRole` ghi vai trò và `NHAT_KY` ở hai lệnh riêng, không dùng transaction | Th | Th | Bọc `$transaction` và dọn tài khoản dở dang khi chỉnh lại module `auth` | Mở từ Bản 1 |
