# Rút kinh nghiệm sau mỗi bản

Scrum rút gọn cho một người: cuối mỗi bản ghi việc đã xong, điều làm tốt, điều chưa tốt, việc sẽ đổi ở bản sau và velocity.

## Bản 0 – Nền tảng (16/11/2026)

**Điểm:** kế hoạch 8, xong 8 (US-01 đến US-04). Phần Docker và CI đã viết nhưng **chưa kiểm thử** nên chưa tính là đã kiểm chứng.

**Demo:** `dev.cmd` chạy cả hệ thống trên Windows không có Docker; trang chủ hiện tên hệ thống và báo "Máy chủ hoạt động bình thường"; 83 test đơn vị/API và 24 test E2E đều qua.

### Làm tốt

- Kiểm tra môi trường trước khi viết mã: phát hiện sớm máy không có Node.js, Docker, MySQL và chuyển sang công cụ portable, không phải dừng lại.
- Chốt phiên bản theo peer dependency thật trên npm thay vì đoán: tránh được TypeScript 7 (ESLint chưa hỗ trợ) và Prisma 8-rc (Better Auth chưa hỗ trợ).
- Viết test trước cho khung máy chủ và bộ định tuyến; test "lưu giờ UTC trên máy múi giờ +7" chặn trước một lớp lỗi về lịch ca thi.
- Bảng màn hình (`screens.ts`) là một nguồn duy nhất sinh ra bộ định tuyến, breadcrumb và test.
- Tìm nguyên nhân gốc thay vì vá: `tsx watch` treo khi stdin là pipe (đổi sang `node --watch`); WebKit bị Smart App Control chặn (không tắt lớp bảo vệ, chạy profile iPhone bằng Chromium trên máy này).

### Chưa tốt

- Lần chạy E2E đầu tiên thất bại vì chưa thử `npm run dev` trước; mất thời gian tìm lỗi ở ba chỗ (Playwright, `concurrently`, `tsx`).
- CLI shadcn tự thêm phụ thuộc (`shadcn`, font Inter) và ghi đè `index.css`; phải gỡ lại bằng tay.
- `TRUNCATE` 24 bảng trước mỗi test chậm khoảng 0,6 giây mỗi test; đổi sang `DELETE`.
- Gói JavaScript của client 541 kB (167 kB gzip) cho một khung trống: cần tách mã theo trang ở Bản 7.

### Đổi ở bản sau

- Mỗi khi thêm lệnh chạy mới, thử ngay đúng cách mà công cụ khác sẽ gọi nó (qua `concurrently`, qua Playwright).
- Sau mỗi lần dùng CLI sinh mã, xem `git status` để biết nó đã đổi những gì.
- Từ Bản 1, E2E dùng CSDL riêng vì kịch bản bắt đầu ghi dữ liệu.
- Mọi đường chạy chưa kiểm chứng được phải ghi rõ "chưa kiểm thử" ở `PROGRESS.md` ngay lúc viết.

### Velocity

| Bản | Điểm kế hoạch | Điểm xong | Ghi chú |
|---|---:|---:|---|
| 0 | 8 | 8 | Gồm cả thời gian dựng môi trường portable |

## Bản 1 – Tài khoản (27/11/2026)

**Điểm:** kế hoạch 23, xong 23 (US-05 đến US-11).

**Demo:** đăng ký bằng email và xác minh bằng mã trong Mailpit, đăng nhập bằng số điện thoại (OTP ghi ra log), quản trị viên cấp quyền người dạy, trang tài khoản, chặn theo vai trò. 299 test đơn vị/API và 48 test E2E đều qua.

### Làm tốt

- Viết test trước cho từng nhóm tiêu chí; bộ đếm lần sai dùng `FakeClock` nên kiểm tra khóa 15 phút trong vài mili giây.
- Một cổng duy nhất cho `/api/auth/*` (ADR 0006): chuẩn hóa định danh, đếm lần sai và dịch lỗi ở một chỗ, thay vì vá từng endpoint của thư viện.
- Giả lập máy chủ nhà cung cấp OAuth để kiểm `state`, PKCE, `tid` và liên kết tài khoản mà không cần khóa thật.
- E2E có CSDL và cổng riêng, không đụng dữ liệu phát triển.

### Chưa tốt

- Google và Microsoft chưa thử với khóa thật; rủi ro chuyển sang cuối dự án.
- `PROGRESS.md` bị lạc hậu so với git (ghi giao diện "chưa commit" khi đã commit); phát hiện khi kiểm tra trước lúc gộp.
- Bộ đếm lần sai nằm trong bộ nhớ, chỉ phù hợp một máy chủ.
- Test máy chủ chạy chậm (155 test mất khoảng 75 giây vì dùng MySQL thật).

### Đổi ở bản sau

- Cập nhật `PROGRESS.md` ngay sau mỗi commit, không dồn lại.
- Kiểm tra `git log` và trạng thái cây làm việc trước khi báo tiến độ.
- Xin khóa Google, Microsoft sớm để thử một lần trước khi kết thúc dự án.
- Bản 2 bắt đầu module `audit` (NHAT_KY) và bộ chọn kì học ở thanh đầu trang người dạy.

### Velocity

| Bản | Điểm kế hoạch | Điểm xong | Ghi chú |
|---|---:|---:|---|
| 1 | 23 | 23 | OAuth chưa thử với khóa thật |
