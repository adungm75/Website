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
