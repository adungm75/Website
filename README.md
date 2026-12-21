# Thi trắc nghiệm có AI giám sát

**[Truy cập quizzaidut.tech](https://quizzaidut.tech)** · [Trạng thái API](https://quizzaidut.tech/api/health)

Website đang vận hành trên VPS Ubuntu 22.04. Người dùng có thể đăng nhập bằng tài khoản Google hoặc Microsoft. Cả hai phương thức đã được cấu hình trên VPS.

Website quản lý thi trắc nghiệm tích hợp AI giám sát, dùng cho một trường đại học hoặc trường phổ thông. Đồ án môn Công nghệ phần mềm, Khoa Điện tử và Trí tuệ nhân tạo, Trường Đại học Bách khoa – Đại học Đà Nẵng.

Người dạy tạo đề (soạn tay, dán văn bản, tải Word/Excel, hoặc nhờ trợ lý AI) và lên lịch ca thi. Người học làm bài trên máy tính hoặc điện thoại. Hệ thống giám sát bằng sự kiện trình duyệt và webcam, cảnh báo 3 lần, dừng bài ở lần vi phạm thứ 4, chấm điểm tự động.

## Hệ thống đang vận hành

Docker Compose quản lý ba dịch vụ trong [docker-compose.prod.yml](docker-compose.prod.yml).

| Dịch vụ | Vai trò |
|---|---|
| `web` | Caddy phục vụ giao diện React qua HTTPS và chuyển tiếp `/api`, `/socket.io` đến máy chủ ứng dụng. |
| `server` | Node.js chạy API và Socket.IO. Prisma tự áp dụng các migration còn thiếu khi khởi động. |
| `db` | MySQL 8.4 lưu dữ liệu trong volume riêng. Compose không công bố cổng MySQL ra ngoài. |

Thông tin xác thực Google, Microsoft và các khóa dịch vụ được giữ trên VPS. Khi cập nhật phiên bản, giữ nguyên cấu hình hiện có và các volume lưu CSDL, ảnh giám sát và dữ liệu Caddy.

## Triển khai lên VPS

Chọn thời điểm ngoài ca thi. Kiểm tra bản sao lưu MySQL, thư mục uploads và ghi lại phiên bản đang chạy. Dùng cùng kiến trúc CPU trên máy build và VPS. Các lệnh dưới đây dùng tên dự án mặc định `thi-trac-nghiem-prod` trong Compose. Giữ nguyên tên dự án đang chạy để dùng đúng volume.

### 1. Đóng gói trên máy Ubuntu

Từ thư mục gốc của repo, dùng Docker để build hai image từ cùng một commit đã kiểm thử và đã push. Thay `user@host` bằng tài khoản SSH của VPS.

```bash
VPS=user@host
git status --short
git rev-parse HEAD
docker build --target server -t thi-trac-nghiem-prod-server:latest .
docker build --target web -t thi-trac-nghiem-prod-web:latest .
docker save -o ~/quizz-images.tar thi-trac-nghiem-prod-server:latest thi-trac-nghiem-prod-web:latest
scp ~/quizz-images.tar "$VPS:~/"
ssh "$VPS"
```

### 2. Đồng bộ trên VPS

Sau khi đăng nhập qua SSH, vào thư mục repo hiện có trên VPS.

```bash
git pull --ff-only
git rev-parse HEAD
```

Đối chiếu mã commit với máy build. Nếu khác nhau, dừng và đồng bộ lại trước khi nạp image.

### 3. Nạp image và kiểm tra dịch vụ

```bash
docker load -i ~/quizz-images.tar
docker compose -f docker-compose.prod.yml up -d --no-build
docker compose -f docker-compose.prod.yml ps
curl -fsS https://quizzaidut.tech/api/health
```

Kiểm tra cả `status` và `database` đều trả về `ok`, sau đó mở trang chủ. Nếu API lỗi, xem `docker compose -f docker-compose.prod.yml logs --tail=100 server`. Script `sh scripts/deploy.sh` dành cho phương án build trực tiếp trên VPS và sẽ build lại các image.

## Sao lưu

[Script sao lưu](scripts/backup.sh) tạo bản sao MySQL và thư mục ảnh bằng chứng, mặc định giữ 14 ngày. Để sao lưu hằng đêm, cần lập lịch chạy `sh scripts/backup.sh` từ thư mục gốc của repo trên VPS.

Kiểm tra nội dung bản sao và thử khôi phục trong môi trường riêng. Nếu `mysqldump` lỗi nhưng `gzip` vẫn hoàn tất, script hiện có thể báo thành công.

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
