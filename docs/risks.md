# Rủi ro cần theo dõi

Nguồn: `HUONG_DAN_XAY_DUNG.md` mục 17 (rủi ro 1–13) và các rủi ro phát hiện khi làm (từ 14). Rà lại ở cuối mỗi bản.

Mức: C = cao, T = trung bình, Th = thấp.

| # | Rủi ro | Khả năng | Ảnh hưởng | Biện pháp | Trạng thái |
|---|---|:---:|:---:|---|---|
| 1 | AI camera báo nhầm → dừng oan | T | C | Từ 27/11/2026 mặc định tính cả 01, 03 (chốt tính mọi loại phát hiện được; không có loại 06); vì vậy cần: lần 3 báo đỏ, gỡ vi phạm, mở lại bài, người dạy tắt được từng loại, đo tỉ lệ báo động giả ở Bản 5 và hạ mặc định nếu vượt 10% | Theo dõi (Bản 4, 5) |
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
| 18 | Bản 1: nhiều yêu cầu đăng nhập song song vượt quá 5 lần thử; mã bị dùng để gửi thư hoặc SMS hàng loạt tới một địa chỉ | T | T | Đã xử lý ngày 27/11/2026: bộ đếm tính cả các lần thử chưa có kết quả (ngày 28/11/2026 bổ sung cho `/email-otp/verify-email`, có test); tối đa 5 mã gửi mỗi địa chỉ hoặc số điện thoại trong 15 phút (test ở `abuse-limits.test.ts`). Còn lại: giới hạn theo IP ở Bản 7 (cần `trust proxy`); bộ đếm trong bộ nhớ chỉ đúng với một máy chủ | Đã xử lý một phần |
| 19 | Bản 1: đăng ký bằng số điện thoại có thể để lại tài khoản không mật khẩu; đổi vai trò và nhật ký ghi ở hai lệnh riêng | Th | Th | Đã xử lý ngày 27/11/2026: dọn tài khoản vừa tạo khi lỗi; vai trò và `NHAT_KY` cùng một transaction | Đã đóng |
| 20 | Bản 2: tài khoản chờ kích hoạt tạo từ danh sách lớp coi email là đã xác minh; người dạy gõ nhầm email thì người chủ email đó đăng nhập Google sẽ vào dòng có họ tên do người dạy nhập | Th | Th | Người dạy thấy nhãn "Chờ kích hoạt" và xóa được thành viên; đăng ký bằng mật khẩu chỉ có hiệu lực sau khi nhập đúng mã, nên người lạ không làm hỏng được dòng; xem ADR 0008 | Theo dõi |
| 22 | Bản 1 (phát hiện ở Bản 2): đăng ký lại ngay sau chủ thật trên email chưa xác minh làm tài khoản mang mật khẩu của kẻ đăng ký sau khi chủ thật nhập mã | C | T | Đã xử lý ngày 28/11/2026: mật khẩu chỉ áp sau khi đúng trình duyệt đã đăng ký nhập mã; nhiều yêu cầu tranh chấp thì không giữ mật khẩu nào (test ở `email-sign-in.test.ts`) | Đã đóng |
| 23 | Bản 2: file `.xlsx` là file nén; một file nhỏ có thể nở ra hàng GB khi mở | T | C | Đã xử lý ngày 28/11/2026: giải nén thử và đếm byte thật, dừng ở 20 MB hoặc 200 mục; giới hạn 2 MB cho file gửi lên; đọc tối đa 1200 dòng | Đã đóng |
| 24 | Bản 2: đáp án suy ra được từ id hoặc thứ tự trong phần hiển thị của câu hỏi (nối `l1↔r1`, thẻ sắp xếp lưu theo thứ tự đúng) | C | T | Đã xử lý ngày 28/11/2026: `AnswerScrambler` đổi id thành ngẫu nhiên và xáo thứ tự trước khi lưu (có test); Bản 3 xáo thêm theo từng bài | Đã đóng |
| 25 | Máy chủ E2E chạy `node --watch` bị khởi động lại giữa lượt chạy (hai lần, chưa rõ file nào đổi); lần khởi động lại xóa màn hình nên không để lại dấu vết | Th | Th | Đã xử lý ngày 28/11/2026: E2E dùng `npm run serve -w @app/server` (không watch); hai lượt chạy đầy đủ sau đó đều đạt | Đã đóng |
| 26 | Bản 2: người dạy sửa một câu đúng lúc câu đó được thêm vào đề, câu bị đổi sau khi đã vào đề | Th | T | Đã xử lý ngày 28/11/2026: sửa câu khóa dòng `cau_hoi` (FOR UPDATE) rồi đếm lại số đề; lưu đề khóa chia sẻ các câu mới (LOCK IN SHARE MODE), nên hai thao tác chờ nhau | Đã đóng |
| 27 | Bản 2 → 3: lên lịch ca thi đúng lúc đang lưu câu của đề | Th | T | Đã xử lý ngày 28/11/2026: lưu đề và tạo ca thi cùng khóa dòng `de_thi` (FOR UPDATE), nên đề không đổi câu giữa lúc kiểm tra và lúc tạo ca | Đã đóng |
| 28 | Bản 3: giao diện tính giờ theo `Asia/Ho_Chi_Minh` cố định, chưa đọc múi giờ quản trị viên đặt cho trường | Th | Th | Đúng cho mọi trường ở Việt Nam; nếu cần thì đưa `mui_gio` vào `GET /api/config` | Theo dõi |
| 29 | Bản 3: socket.io-client không tự kết nối lại sau khi bắt tay bị từ chối (phiên hết hạn); đăng nhập lại mà không tải trang thì chuông không nhận thông báo trực tiếp | Th | Th | Danh sách vẫn tải lại qua HTTP khi mở chuông; nếu cần thì tạo lại kết nối khi người dùng đổi | Theo dõi |
| 30 | Bản 2 (phát hiện ở Bản 3): hai người dạy lưu hai đề khác nhau cùng lúc thì MySQL deadlock ở khóa khoảng (gap lock) của `de_thi_cau_hoi`, một người nhận lỗi `EXAM_BUSY` | T | T | Đã xử lý ngày 28/11/2026: giao dịch lưu đề chạy ở mức READ COMMITTED (các dòng cần thiết vẫn khóa tường minh), deadlock còn sót thì tự chạy lại tối đa 3 lần; E2E lặp 3 lần × 3 trình duyệt đều đạt | Đã đóng |
| 21 | Bản 2: ExcelJS 4.4.0 phụ thuộc `uuid` < 11.1.1 (GHSA-w5hq-g745-h8pq, mức trung bình) | Th | Th | Lỗi chỉ ở v3/v5/v6 khi truyền `buf`; ExcelJS dùng v4. Theo dõi bản ExcelJS mới | Theo dõi |
