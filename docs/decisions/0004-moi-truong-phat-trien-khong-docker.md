# ADR 0004: Môi trường phát triển không có Docker

- Ngày: 16/11/2026
- Trạng thái — Đã ngừng áp dụng khi chuyển sang Ubuntu. Xem [hướng dẫn hiện tại](../../README.md).

## Bối cảnh

Đặc tả lấy Docker Compose làm cách chạy chuẩn. Máy phát triển (Windows 11) không có Node.js, Docker, WSL hay MySQL. Cài Docker Desktop cần quyền quản trị, bật WSL2, khởi động lại máy và người dùng tự chấp nhận giấy phép. Máy còn bật Smart App Control, chặn các file chạy không ký số chưa có uy tín.

## Quyết định

1. Dùng **công cụ portable** đặt trong `.tools/` (đã git-ignore, không cần quyền quản trị, không sửa PATH hệ thống): Node.js 22 (kiểm SHA-256), MySQL 8.4 (kiểm chữ ký số của Oracle), Mailpit (kiểm SHA-256 theo bản phát hành trên GitHub). MySQL và Mailpit chỉ nghe trên `127.0.0.1`.
2. `dev.cmd` (gọi `scripts/dev.ps1`) là cách chạy trên máy này: bật MySQL và Mailpit, áp migration, nạp dữ liệu mẫu lần đầu, chạy API và web. `dev.cmd exec <lệnh>` chạy lệnh bất kỳ với Node.js portable; `dev.cmd stop` tắt MySQL và Mailpit.
3. **Docker, Caddy và CI vẫn được viết** theo đặc tả nhưng ghi rõ **"chưa kiểm thử"** trong `PROGRESS.md` cho tới khi chạy được trên máy có Docker hoặc trên GitHub.
4. **Giả lập iPhone chạy bằng Chromium trên máy này** (`E2E_WEBKIT=off`) vì Smart App Control chặn bản WebKit không ký số của Playwright. Không tắt Smart App Control. CI trên Linux chạy WebKit thật.
5. Máy chủ mặc định nghe trên `127.0.0.1` (`HOST`), container đặt `HOST=0.0.0.0`.
6. Email: có SMTP thì gửi qua SMTP (Mailpit khi phát triển); không cấu hình SMTP thì ghi nội dung thư ra log (cài đặt ở Bản 1).

## Hệ quả

- Cấu hình MySQL portable cố ý giống dịch vụ `db` của Docker (8.4, UTC, utf8mb4, tài khoản `app/app` và `root/root`) để hai đường chạy cho cùng kết quả.
- Yêu cầu "chạy được bằng `docker compose up`" chưa được kiểm chứng; đây là rủi ro số 14 trong `docs/risks.md` và là việc cần người dùng làm (cài Docker Desktop).
- Hành vi riêng của Safari chỉ được kiểm trên CI và trên iPhone thật.
