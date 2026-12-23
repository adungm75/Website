# Thi trắc nghiệm có AI giám sát

**[Truy cập quizzaidut.tech](https://quizzaidut.tech)** · [Trạng thái API](https://quizzaidut.tech/api/health)

Website đang vận hành trên VPS Ubuntu 22.04. Người dùng có thể đăng nhập bằng tài khoản Google hoặc Microsoft. Cả hai phương thức đã được cấu hình trên VPS.

Website quản lý thi trắc nghiệm tích hợp AI giám sát, dùng cho một trường đại học hoặc trường phổ thông. Đồ án môn Công nghệ phần mềm, Khoa Điện tử và Trí tuệ nhân tạo, Trường Đại học Bách khoa – Đại học Đà Nẵng.

Người dạy tạo đề (soạn tay, dán văn bản, tải Word/Excel, hoặc nhờ trợ lý AI) và lên lịch ca thi. Người học làm bài trên máy tính hoặc điện thoại. Hệ thống giám sát bằng sự kiện trình duyệt và webcam, cảnh báo 3 lần, dừng bài ở lần vi phạm thứ 4, chấm điểm tự động.

## Hệ thống đang vận hành

Docker Compose quản lý ba dịch vụ trong `/root/quizz-site/docker-compose.prod.yml` trên VPS.

| Dịch vụ | Vai trò |
|---|---|
| `web` | Caddy phục vụ giao diện React qua HTTPS và chuyển tiếp `/api`, `/socket.io` đến máy chủ ứng dụng. |
| `server` | Node.js chạy API và Socket.IO. Prisma tự áp dụng các migration còn thiếu khi khởi động. |
| `db` | MySQL 8.4 lưu dữ liệu trong volume riêng. Compose không công bố cổng MySQL ra ngoài. |

Thông tin xác thực Google, Microsoft và các khóa dịch vụ được giữ trên VPS. Khi cập nhật phiên bản, giữ nguyên cấu hình hiện có và các volume lưu CSDL, ảnh giám sát và dữ liệu Caddy.

## Triển khai lên VPS

Bản đang chạy dùng dự án Compose `quizz-site` trong `/root/quizz-site`, với tệp Compose có sẵn chứa hai thẻ `quizz-server` và `quizz-web`. Mã nguồn được giữ ở Ubuntu cá nhân. Không khởi động lại dự án `thi-trac-nghiem-prod` bằng tệp mẫu trong repo hoặc chạy trình đặt lại dữ liệu cũ.

### Cập nhật web và API

Trên Ubuntu cá nhân, dùng Node.js 22, Docker, Git và SSH. Máy build và VPS phải cùng kiến trúc. Từ gốc repo, cài thư viện bằng `npm ci` khi mới tải dự án hoặc khi thư viện thay đổi. Đặt đích SSH trong phiên terminal, thay IP_VPS bằng địa chỉ thật.

```bash
export QUIZZ_VPS=root@IP_VPS
npm run vps:status
```

Chọn thời điểm nhóm không thi, dự phòng gián đoạn ngắn khi đổi hai container. Sau khi commit và push lên main, dùng lệnh sau.

```bash
npm run deploy
```

Có thể truyền đích trực tiếp, ví dụ `npm run deploy -- root@IP_VPS`. Lệnh kiểm tra trạng thái Git, lint, kiểu dữ liệu và kiểm thử với MySQL tạm. Docker build hai image từ cùng bản mã nguồn Git, gắn mã commit, gửi sang VPS bằng SSH rồi đối chiếu SHA-256, kiến trúc và nhãn image.

Trước khi đổi, script kiểm tra MySQL, tên volume, ca đang mở và bài đang làm. Nếu thư mục migration trong hai image khác nhau, lệnh dừng để rà soát khả năng phục hồi CSDL riêng. Lệnh chỉ cập nhật image web và API, giữ nguyên cấu hình dịch vụ trên VPS. Khi hai dịch vụ đã dừng, script kiểm tra lại ca thi, tạo bản sao MySQL và uploads, sau đó mở lại web và API. Nếu kiểm tra trang chủ, API hoặc volume thất bại, script thử khởi động lại phiên bản cũ.

Kiểm tra sau triển khai bằng lệnh sau.

```bash
npm run vps:status
```

Dùng `npm run vps:rollback` khi cần quay lại. Lệnh kiểm tra ca thi và sao lưu trước khi đổi về hai image trước đó. Sau khi cập nhật thành công, script chỉ dọn thẻ 12 ký tự của phiên bản dự phòng cũ hơn nếu không còn container sử dụng. Nếu SSH bị ngắt, kiểm tra trạng thái trước khi thử lại. Khi khôi phục tự động thất bại, xem log bằng `docker compose -p quizz-site -f /root/quizz-site/docker-compose.prod.yml logs --tail 100 server web` trên VPS.

## Sao lưu

### Cài lịch một lần từ Ubuntu cá nhân

```bash
npm run vps:install-backup -- root@IP_VPS
```

Lệnh cài script trong `/root/quizz-site`, tạo bản sao đầu tiên và bật `quizz-backup.timer` của systemd. Kiểm tra và bỏ lịch cũ nếu từng cài cron cho dự án khác. Lịch mới chạy lúc 02 giờ mỗi ngày theo giờ Việt Nam, chạy bù nếu máy tắt và thử lại sau 15 phút nếu lỗi. Dùng `npm run vps:backup -- root@IP_VPS` để sao lưu thủ công sau khi cài. Trên VPS, kiểm tra lịch và nhật ký bằng các lệnh sau.

```bash
systemctl list-timers --all quizz-backup.timer
journalctl -u quizz-backup.service -n 30 --no-pager
du -sh /root/quizz-backups/*
```

Trong `/root/quizz-backups`, giữ 7 bản hằng ngày, 4 bản đầu tuần có sao lưu thành công, 2 bản trước khi chuyển phiên bản và 7 bản thủ công. Bản tuần dùng liên kết cứng với bản ngày. Chỉ dọn bản hoàn tất trong từng nhóm sau khi tạo thành công bản mới. Các thư mục lịch sử khác được giữ nguyên.

Mỗi bộ gồm bản xuất SQL, uploads, tên image API và SHA-256. Để kiểm tra, vào thư mục của một bản sao rồi chạy `sha256sum -c SHA256SUMS`, `gzip -t database.sql.gz` và `tar -tzf uploads.tar.gz >/dev/null`. Định kỳ nhập thử SQL vào MySQL riêng và giải nén uploads vào thư mục trống. Sao lưu hằng ngày không dừng ghi nên ảnh đang được tải lên có thể lệch thời điểm với bản SQL. Bản sao lưu trên VPS vẫn có thể mất cùng máy chủ. Cần giữ thêm bản riêng tư ngoài VPS và giới hạn người có quyền truy cập ảnh.

## Kiểm thử tải

Chạy `npm run test:load` trên Ubuntu cá nhân. Xem [điều kiện và cách đọc kết quả](docs/test-plan.md#8-kiểm-thử-tải-bản-7).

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
