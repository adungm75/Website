# ADR 0003: Ánh xạ bảng của Better Auth

- Ngày: 16/11/2026
- Trạng thái: Chấp nhận (schema đã có từ Bản 0; phần đăng nhập cài đặt ở Bản 1)

## Bối cảnh

`HUONG_DAN_XAY_DUNG.md` mục 6.1 yêu cầu Better Auth dùng các bảng `NGUOI_DUNG`, `TAI_KHOAN_LIEN_KET`, `PHIEN_DANG_NHAP`, `MA_XAC_MINH`, và liệt kê cột `mat_khau_hash` ở `NGUOI_DUNG`. Better Auth lại lưu mật khẩu băm ở bảng tài khoản liên kết (dòng có nhà cung cấp `credential`), không lưu ở bảng người dùng.

## Quyết định

1. Bốn model Prisma mang đúng tên và field mà Better Auth mong đợi (`User`, `Account`, `Session`, `Verification` với `emailVerified`, `providerId`, `accountId`…), còn tên bảng và cột trong CSDL là tiếng Việt qua `@@map`/`@map`. Nhờ vậy không phải khai báo ánh xạ tên trong cấu hình Better Auth.
2. **`mat_khau_hash` nằm ở `TAI_KHOAN_LIEN_KET`** (field `Account.password`), không có ở `NGUOI_DUNG`. Giữ một cột luôn rỗng ở `NGUOI_DUNG` chỉ gây hiểu nhầm.
3. `NGUOI_DUNG.email` cho phép rỗng và duy nhất khi có: tài khoản tạo từ danh sách lớp hoặc đăng ký bằng số điện thoại có thể chưa có email.
4. Vai trò (`vai_tro`), mã số, lớp gốc, ngày sinh là field bổ sung của `User`; người dùng không tự đổi được vai trò.

## Hệ quả

- Đây là chỗ khác với bảng ở mục 6.1; đã ghi ở `docs/srs.md` mục 8 và `PROGRESS.md`.
- Bản 1 cần kiểm tra lại việc Better Auth làm việc với `email` rỗng và chọn cách tạo tài khoản cho người đăng ký bằng số điện thoại.
