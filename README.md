# Thi trắc nghiệm

Website quản lý thi trắc nghiệm tích hợp AI giám sát, dùng cho một trường đại học hoặc trường phổ thông. Đồ án môn Công nghệ phần mềm, Khoa Điện tử và Trí tuệ nhân tạo, Trường Đại học Bách khoa – Đại học Đà Nẵng.

Người dạy tạo đề (soạn tay, dán văn bản, tải Word/Excel, hoặc nhờ trợ lý AI) và lên lịch ca thi. Người học làm bài trên máy tính hoặc điện thoại. Hệ thống giám sát bằng sự kiện trình duyệt và webcam, cảnh báo 3 lần, dừng bài ở lần vi phạm thứ 4, chấm điểm tự động.

> **Trạng thái:** đã xong Bản 0 đến Bản 7: tài khoản, học vụ, ngân hàng câu hỏi, ca thi và làm bài, giám sát trình duyệt và camera, đồng ý giám sát, nhập đề và trợ lý AI, tổng quan, báo cáo, trang hệ thống. Một số phần chưa thử trong môi trường thật:
>
> - đăng nhập Google và Microsoft, AI (Groq/OpenRouter) với khóa thật;
> - Docker và bản production;
> - k6 trên máy thật.

## Yêu cầu

- Node.js 22 (từ 22.22 trở lên)
- MySQL 8.4 và Mailpit: chạy bằng Docker, hoặc bản portable trên Windows (xem cách 3)

## Chạy

### Cách 1: Docker cho tất cả

```bash
docker compose up
```

Lần đầu sẽ build image, áp migration và nạp dữ liệu mẫu. **Cách này chưa được kiểm thử** (máy phát triển không có Docker).

### Cách 2: Node.js trên máy, Docker cho MySQL và Mailpit

```bash
docker compose up -d db mailpit
npm install
npm run db:deploy      # tạo bảng
npm run seed           # dữ liệu mẫu (trường đại học); npm run seed:pho-thong cho trường phổ thông
npm run dev            # API và web
```

### Cách 3: Windows không có Docker

Đặt bản portable của Node.js 22, MySQL 8.4 và (tùy chọn) Mailpit vào `.tools\node`, `.tools\mysql`, `.tools\mailpit`, rồi chạy:

```bat
dev.cmd                  :: bật MySQL + Mailpit, tạo bảng, nạp dữ liệu mẫu lần đầu, chạy API + web
dev.cmd services         :: chỉ bật MySQL + Mailpit
dev.cmd exec npm test    :: chạy một lệnh bất kỳ với Node.js portable
dev.cmd stop             :: tắt MySQL + Mailpit
```

Không cần quyền quản trị và không sửa PATH của hệ thống.

### Địa chỉ

| Thành phần | Địa chỉ |
|---|---|
| Web | http://localhost:5173 |
| API | http://localhost:3000/api/health |
| Hộp thư thử (Mailpit) | http://localhost:8025 |

Tài khoản mẫu (mật khẩu chung `Demo@1234`) do `npm run seed` tạo; quản trị viên là `admin@demo.local` (khớp `ADMIN_EMAIL`), người dạy là `giangvien@demo.local`, người học là `sv01@demo.local` đến `sv12@demo.local`.

Bộ dữ liệu đại học còn có các phần sau, để demo được ngay:

- lớp "Công nghệ phần mềm, nhóm 01" (mã tham gia `CNPM2601`) gồm 12 sinh viên;
- 40 câu hỏi đủ 4 loại;
- đề "Kiểm tra giữa kì · Công nghệ phần mềm";
- ba ca thi:
  - một ca đang mở trong 7 ngày;
  - một ca sắp giao;
  - một ca đã kết thúc, có điểm và vi phạm mẫu.

Chạy lại `npm run seed` thì các mục trên được tạo lại từ đầu. Khi chạy dev, trang `/dev/dang-nhap-nhanh` liệt kê và đăng nhập nhanh bằng các tài khoản này; bản production không có trang đó. Thư xác minh và đặt lại mật khẩu xem ở Mailpit; mã OTP số điện thoại được ghi ra log của máy chủ.

## Lệnh thường dùng

| Lệnh | Việc |
|---|---|
| `npm run dev` | Chạy API (cổng 3000) và web (cổng 5173) có tự tải lại |
| `npm run lint` | ESLint và kiểm tra định dạng Prettier |
| `npm run typecheck` | Kiểm tra kiểu TypeScript |
| `npm test` | Test đơn vị và test API (cần MySQL đang chạy) |
| `npx vitest run <đường dẫn>` | Chạy một file test |
| `npm run test:coverage` | Test kèm độ phủ |
| `npm run test:e2e` | Test đầu cuối bằng Playwright (Desktop Chrome, iPhone 13, Pixel 7), dùng CSDL riêng `thi_trac_nghiem_e2e` (cổng API 3100, web 5174), cần MySQL (và Mailpit cho kịch bản đọc mã trong thư) |
| `npm run build` | Build web và máy chủ |
| `npm run db:migrate` | Tạo migration mới sau khi sửa `server/prisma/schema.prisma` |
| `npm run db:deploy` | Áp migration vào CSDL |
| `npm run seed` | Nạp dữ liệu mẫu |


Lần đầu chạy test đầu cuối cần tải trình duyệt: `npx playwright install chromium webkit`. Trên máy Windows bật Smart App Control, WebKit của Playwright bị chặn: đặt biến `E2E_WEBKIT=off` (`dev.cmd exec` tự đặt) để profile iPhone chạy bằng Chromium.

## Cấu trúc

```text

├── docs/                   yêu cầu, thiết kế, giao diện, kiểm thử, backlog, rủi ro, quyết định
├── packages/shared/        schema Zod, kiểu dữ liệu, hằng số dùng chung
├── client/                 giao diện React + Vite + Tailwind + shadcn/ui
├── server/                 Express + Prisma + Socket.IO
├── e2e/                    kịch bản Playwright
├── scripts/                dev.ps1 (Windows), deploy.sh, backup.sh
├── load/                   kịch bản thử tải k6
├── deploy/                 Caddyfile của bản production
├── docker-compose.yml      MySQL, Mailpit, server, client cho môi trường phát triển
├── docker-compose.prod.yml MySQL, API, Caddy cho bản production
├── Dockerfile              image production (API và web)
└── .github/workflows/      CI
```

Máy chủ chia module theo tầng route → service → repository; module khác chỉ gọi nhau qua service. Xem [docs/design.md](docs/design.md).

## Tài liệu

| File | Nội dung |
|---|---|
| [docs/srs.md](docs/srs.md) | User story và tiêu chí Cho – Khi – Thì |
| [docs/design.md](docs/design.md) | Kiến trúc, ERD, API, sơ đồ UML |
| [docs/ui.md](docs/ui.md) | Thiết kế giao diện, token, màn hình |
| [docs/test-plan.md](docs/test-plan.md), [docs/test-report.md](docs/test-report.md) | Kế hoạch và kết quả kiểm thử |
| [docs/backlog.md](docs/backlog.md), [docs/retro.md](docs/retro.md) | Backlog có story point, rút kinh nghiệm từng bản |
| [docs/risks.md](docs/risks.md) | Rủi ro và biện pháp |
| [docs/decisions/](docs/decisions/) | Các quyết định kỹ thuật (ADR) |

## Triển khai lên VPS

**Phần này chưa được kiểm thử** (máy phát triển không có Docker). Cần một VPS có Docker và một tên miền đã trỏ bản ghi A về VPS.

```bash
git clone <repo> && cd <repo>
cp .env.example .env
# Sửa .env: DOMAIN, MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD, BETTER_AUTH_SECRET (openssl rand -base64 32),
# ADMIN_EMAIL, SMTP_*, và các khóa tùy chọn (Google, Microsoft, Groq, VAPID).
scripts/deploy.sh      # build, áp migration, chạy MySQL + API + Caddy (HTTPS tự động)
```

- `docker-compose.prod.yml` chạy ba dịch vụ:
  - `db`: MySQL, không mở cổng ra ngoài;
  - `server`: API, tự áp migration khi khởi động;
  - `web`: Caddy, phục vụ giao diện đã build và chuyển `/api`, `/socket.io` vào API.
- `deploy/Caddyfile` đặt HTTPS, HSTS và Content-Security-Policy. CSP có `'wasm-unsafe-eval'` và `worker-src 'self'`, vì AI camera chạy WebAssembly trong worker.
- `scripts/backup.sh` sao lưu CSDL (mysqldump) và thư mục ảnh bằng chứng mỗi đêm, giữ 14 ngày. Dòng crontab mẫu có trong đầu file.
- Bản production không có tài khoản mẫu: lệnh seed từ chối chạy khi `NODE_ENV=production`. Quản trị viên là người đăng ký bằng `ADMIN_EMAIL` và xác minh email đó.

Thử tải (k6):

1. `npm run seed`.
2. `npx tsx server/scripts/prepare-load-test.ts`: tạo 100 người học và một ca thi đang mở.
3. `k6 run load/exam.k6.js`.

Xem chỉ tiêu ở `docs/test-plan.md` mục 8.
