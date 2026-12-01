# Báo cáo kiểm thử

Kết quả các lần chạy theo `docs/test-plan.md`. Mỗi bản thêm một mục; số đo của `HUONG_DAN_XAY_DUNG.md` mục 11 được điền dần.

## Bản 0 – Nền tảng (16/11/2026)

Môi trường: Windows 11, Node.js 22.23.5, MySQL 8.4.13 (portable, UTC), Chromium 159 của Playwright. Không có Docker.

### Kết quả tự động

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | Đạt (ESLint 10 + Prettier) |
| `npm run typecheck` | Đạt (gốc và 4 workspace) |
| `npm test` | Đạt: 12 file, **83 test** |
| `npm run test:coverage` | Dòng lệnh 83,49% · nhánh 85% · hàm 83,11% · câu lệnh 82,11% |
| `npm run build` | Đạt: gói JavaScript của client 541 kB (167 kB gzip), server một file bundle |
| `npm run test:e2e` | Đạt: **24 test** (8 kịch bản × 3 thiết bị), 19 giây |

Phân bổ test đơn vị và API:

| Gói | File | Test | Nội dung |
|---|---:|---:|---|
| `packages/shared` | 2 | 4 | Hợp đồng lỗi API, giờ máy chủ, thông báo Zod tiếng Việt |
| `server` | 7 | 32 | `Clock`, biến môi trường, middleware lỗi, service và route hệ thống, Socket.IO, cấu trúc CSDL (24 bảng, ràng buộc duy nhất), lưu giờ UTC, tiếng Việt và JSON |
| `client` | 3 | 47 | Bảng tên gọi, API client, bộ định tuyến (29 đường dẫn + trang chủ + 404), bố cục theo vai trò |

Kịch bản đầu cuối của Bản 0 (`e2e/tests/smoke.spec.ts`), chạy trên Desktop Chrome, iPhone 13 và Pixel 7:

1. Trang chủ hiện tên hệ thống, nối được máy chủ (trình duyệt → proxy Vite → Express → MySQL) và dẫn tới trang đăng nhập.
2. Chữ Be Vietnam Pro tự host, màu chính `#2563EB`, không có logo.
3. Người học: thanh tab ở dưới trên điện thoại (cao ≥ 44 px), thanh ngang ở trên trên máy tính.
4. Người dạy: thanh bên trên máy tính, ngăn kéo trên điện thoại.
5. Chế độ thi không có điều hướng.
6. Rộng 360 px không tràn ngang.
7. Không có lỗi truy cập mức nghiêm trọng (axe) ở 6 trang.
8. Đường dẫn lạ hiện trang "Không tìm thấy trang".

### Giới hạn của lần kiểm thử này

- **Profile iPhone 13 chạy bằng Chromium**, không phải WebKit: Smart App Control của máy chặn bản WebKit không ký số của Playwright. WebKit thật sẽ chạy trên CI.
- **Docker Compose chưa chạy lần nào** (máy không có Docker): `docker-compose.yml`, `Dockerfile.dev` chỉ mới được kiểm tra cú pháp YAML.
- **CI trên GitHub chưa chạy lần nào** (chưa có repo từ xa); các lệnh của CI đã chạy đạt trên máy.
- Chưa có kiểm thử trên thiết bị thật (bắt đầu từ Bản 3).

### Đường chạy đã kiểm chứng bằng tay

- `dev.cmd` từ trạng thái tắt hẳn: MySQL, Mailpit, migration, dữ liệu mẫu, API và web lên sau khoảng 14 giây; trang chủ trả 200; `/api/health` qua proxy trả `{"status":"ok","database":"ok"}`.
- Bản bundle production của máy chủ (`npm run build -w @app/server` rồi `node dist/server.js` với `NODE_ENV=production`) trả đúng `/api/health`, `/api/time` và lỗi 404 dạng thống nhất.
- Sửa một file nguồn của máy chủ khi đang chạy dev thì máy chủ tự khởi động lại.
- `npm run seed` chạy hai lần không sinh dữ liệu trùng; `--if-empty` bỏ qua khi đã có cấu hình trường.

### Số đo theo mục 11 (điền dần)

| Chỉ tiêu | Mục tiêu | Đo được | Bản |
|---|---|---|---|
| Trang làm bài tải | < 2 giây | chưa đo | 3, 7 |
| Chấm sau khi nộp | < 5 giây | chưa đo | 3, 7 |
| Cảnh báo tới người dạy | < 2 giây | chưa đo | 4, 7 |
| 100 người thi cùng lúc | không lỗi | chưa đo | 7 |
| AI camera: báo động giả / bỏ sót | < 10% / < 20% | chưa đo | 5 |
| Độ phủ logic chính | ≥ 80% dòng lệnh | 83,49% (toàn bộ mã Bản 0) | 0 |

## Bản 1 – Tài khoản (27/11/2026)

Môi trường như Bản 0 (Windows 11, Node.js 22.23.5, MySQL 8.4.13 portable, Chromium của Playwright, không Docker). E2E chạy trên CSDL riêng `thi_trac_nghiem_e2e` (API cổng 3100, web cổng 5174), được xóa và nạp lại mỗi lần chạy.

### Kết quả tự động

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | Đạt |
| `npm run typecheck` | Đạt (gốc và 4 workspace) |
| `npm test` | Đạt: 29 file, **306 test** |
| `npm run test:e2e` (`E2E_WEBKIT=off`) | Đạt: **48 test** (16 kịch bản × 3 thiết bị), 1,6 phút |

| Gói | File | Test |
|---|---:|---:|
| `packages/shared` | 3 | 16 |
| `server` | 18 | 162 |
| `client` | 8 | 128 |

Test máy chủ của Bản 1 theo user story: email và mã xác minh (US-05), số điện thoại và OTP giả (US-06), OAuth với máy chủ nhà cung cấp giả lập (US-07), quên mật khẩu và bộ đếm lần sai dùng `FakeClock` (US-08), phân quyền và quản trị người dùng có ghi `NHAT_KY` (US-09), hồ sơ, đổi mật khẩu, `/api/config`, ngày sinh ở trường phổ thông (US-10, US-11). Test giao diện: chặn theo vai trò ở bộ định tuyến, các trang đăng nhập, đăng ký, quên mật khẩu, tài khoản, quản trị người dùng.

Kịch bản đầu cuối của Bản 1 (`e2e/tests/accounts.spec.ts`), mỗi kịch bản chạy trên Desktop Chrome, iPhone 13 và Pixel 7:

1. **Kịch bản 1 (HD 12.1):** quản trị viên đăng nhập và cấp quyền người dạy cho một tài khoản.
2. Người học không vào được trang và API của người dạy, quản trị.
3. Khách bị đưa tới trang đăng nhập rồi quay lại đúng trang đã hỏi.
4. Đăng nhập sai báo lỗi tiếng Việt và ở lại trang đăng nhập.
5. Đăng ký bằng email, xác minh bằng mã trong thư (Mailpit), đăng xuất.
6. Trang tài khoản: sửa hồ sơ, tải lại vẫn thấy.
7. Đăng nhập nhanh bằng tài khoản mẫu khi phát triển.
8. Các trang tài khoản dùng được ở 360 px và không có lỗi truy cập nghiêm trọng (axe).

Sau khi review: ở production, thư và SMS giả không ghi nội dung (mã) ra log, và `npm run seed` từ chối chạy (2 test mới ở `server/src/notify/adapters.test.ts`). Sau đó xử lý rủi ro 18 và 19 (7 test mới ở `server/src/auth/abuse-limits.test.ts`): đăng nhập sai song song vẫn chỉ cho 5 lần, tối đa 5 mã gửi mỗi địa chỉ hoặc số điện thoại trong 15 phút, vai trò và nhật ký cùng một transaction, đăng ký số điện thoại lỗi không để lại tài khoản dở dang.

Kịch bản 5 đọc mã từ Mailpit nên bị bỏ qua nếu Mailpit không chạy.

### Giới hạn của lần kiểm thử này

- **Google và Microsoft chưa thử với khóa thật.** Test chỉ dùng máy chủ nhà cung cấp giả lập (kiểm `state`, PKCE, `tid`, liên kết theo email đã xác minh).
- **SMS chưa thử với nhà cung cấp thật:** OTP chỉ ghi ra log.
- Trên máy phát triển, profile iPhone 13 chạy bằng Chromium (Smart App Control chặn WebKit không ký số); trên CI đã chạy bằng WebKit thật.
- Docker Compose vẫn chưa chạy lần nào. CI trên GitHub chạy lần đầu ngày 27/11/2026: job E2E đỏ vì thiếu `E2E_DATABASE_URL` (MySQL của CI chỉ có tài khoản root); sau khi sửa (commit `69a0ff0`) cả hai job đều xanh, E2E: 45 đạt, 3 bỏ qua (kịch bản đăng ký đọc mã từ Mailpit, CI không có Mailpit) trên Desktop Chrome, iPhone 13 (WebKit thật) và Pixel 7.
- Bộ đếm lần sai nằm trong bộ nhớ máy chủ (ADR 0006).
- Giới hạn theo IP chưa có (Bản 7).

### Số đo theo mục 11

Không đo thêm chỉ tiêu nào ở Bản 1. Độ phủ chưa chạy lại cho Bản 1 (`npm run test:coverage`).

## Bản 7 – Hoàn thiện (01/12/2026)

Môi trường như các bản trước: Windows 11, Node.js 22.23.5, MySQL 8.4.13 portable, Chromium của Playwright, không có Docker, không có k6.

### Kết quả tự động

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | Đạt |
| `npm run typecheck` | Đạt |
| `npm test` | Đạt: 122 file, **1167 test**. Hai lượt chạy toàn bộ khi máy đang chạy song song E2E có 1 test giao diện quá thời gian; đã tăng thời gian chờ của client, chạy lại thì đạt |
| `npm run test:e2e` (`E2E_WEBKIT=off`) | 136 đạt, 17 bỏ qua. Ba lượt hỏng của kịch bản mới Q1/ca thi phát hiện lỗi truy cập thật (nút "Hủy ca" có tên đọc không chứa chữ hiện trên nút). Đã sửa; kịch bản đó và các kịch bản ca thi, lịch thi chạy lại đạt 30/30 |

Thêm ở Bản 7:

- **Test đơn vị và API:**
  - bảng điểm, tỷ lệ đúng từng câu, báo cáo vi phạm (`session-report.test.ts`);
  - API kết quả, file Excel, báo cáo theo kì/lớp, kể cả người dạy khác lớp (`reports.routes.test.ts`);
  - mặc định giám sát và ngưỡng camera, cấu hình AI, nhật ký có lọc (`settings.routes.test.ts`);
  - `SwitchableAiProvider`;
  - ngưỡng của `CameraRules`;
  - 40 câu mẫu hợp lệ;
  - biến `TRUST_PROXY`.
- **Test giao diện:** G1, G9 (kết quả ca, báo cáo), Q3, biểu mẫu G7 lấy mặc định của trường.
- **E2E** (`staff-pages.spec.ts`):
  - G1, G9 báo cáo, Q1, danh sách ca thi, Q3 ở 360 px có axe;
  - quản trị viên đổi hạn mức AI rồi thấy dòng nhật ký.

### Số đo theo mục 11

- **Gói JavaScript ban đầu:** 360 kB (112 kB gzip), sau khi tách mã theo trang; trước đó 951 kB. Trang làm bài thêm 37 kB.
- **Thử tải k6 (100 người):** chưa chạy vì máy không có k6. Kịch bản và cách chạy ở `docs/test-plan.md` mục 8.

### Giới hạn của lần kiểm thử này

- Bản production chưa chạy lần nào: Dockerfile, Caddy, `deploy.sh`, `backup.sh`.
- `docker compose up` với dữ liệu mẫu cũng chưa chạy. Riêng lệnh seed mới đã chạy hai lần liền trên CSDL dev, không lỗi.
- Chưa thử với khóa thật của Groq hay OpenRouter; chưa thử camera thật, Safari/iOS, thiết bị thật.
