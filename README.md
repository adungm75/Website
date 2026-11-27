# Thi trắc nghiệm

Website quản lý thi trắc nghiệm tích hợp AI giám sát, dùng cho một trường đại học hoặc trường phổ thông. Đồ án môn Công nghệ phần mềm, Khoa Điện tử và Trí tuệ nhân tạo, Trường Đại học Bách khoa – Đại học Đà Nẵng.

Người dạy tạo đề (soạn tay, dán văn bản, tải Word/Excel, hoặc nhờ trợ lý AI) và lên lịch ca thi. Người học làm bài trên máy tính hoặc điện thoại. Hệ thống giám sát bằng sự kiện trình duyệt và webcam, cảnh báo 3 lần, dừng bài ở lần vi phạm thứ 4, chấm điểm tự động.

> **Trạng thái:** đã xong Bản 0 (nền tảng) và Bản 1 (tài khoản: email, số điện thoại, Google, Microsoft, vai trò, trang tài khoản). Đăng nhập Google và Microsoft chưa thử với khóa thật. Tiến độ chi tiết và các phần chưa kiểm thử: [PROGRESS.md](PROGRESS.md).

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

Không cần quyền quản trị và không sửa PATH của hệ thống. Thư mục `.tools\` không được commit.

### Địa chỉ

| Thành phần | Địa chỉ |
|---|---|
| Web | http://localhost:5173 |
| API | http://localhost:3000/api/health |
| Hộp thư thử (Mailpit) | http://localhost:8025 |

Tài khoản mẫu (mật khẩu chung `Demo@1234`) do `npm run seed` tạo; quản trị viên là `admin@demo.local` (khớp `ADMIN_EMAIL`). Khi chạy dev, trang `/dev/dang-nhap-nhanh` liệt kê và đăng nhập nhanh bằng các tài khoản này; bản production không có trang đó. Thư xác minh và đặt lại mật khẩu xem ở Mailpit; mã OTP số điện thoại được ghi ra log của máy chủ.

## Cấu hình

Không có file `.env` thì hệ thống vẫn chạy ở chế độ phát triển với các dịch vụ giả (OTP ghi ra log, AI giả, thư vào Mailpit). Muốn dùng khóa thật thì chép `.env.example` thành `.env` rồi điền giá trị. **Không commit `.env`.**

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

Trước khi commit: `npm run lint && npm run typecheck && npm test`.

Lần đầu chạy test đầu cuối cần tải trình duyệt: `npx playwright install chromium webkit`. Trên máy Windows bật Smart App Control, WebKit của Playwright bị chặn: đặt biến `E2E_WEBKIT=off` (`dev.cmd exec` tự đặt) để profile iPhone chạy bằng Chromium.

## Cấu trúc

```text
├── HUONG_DAN_XAY_DUNG.md   đặc tả đầy đủ của dự án
├── PROGRESS.md             tiến độ
├── docs/                   yêu cầu, thiết kế, giao diện, kiểm thử, backlog, rủi ro, quyết định
├── packages/shared/        schema Zod, kiểu dữ liệu, hằng số dùng chung
├── client/                 giao diện React + Vite + Tailwind + shadcn/ui
├── server/                 Express + Prisma + Socket.IO
├── e2e/                    kịch bản Playwright
├── scripts/                dev.ps1 (bộ khởi chạy cho Windows)
├── docker-compose.yml      MySQL, Mailpit, server, client cho môi trường phát triển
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

Bản production (`docker-compose.prod.yml`, Caddy, `scripts/deploy.sh`, `scripts/backup.sh`) thuộc Bản 7 và chưa có.
