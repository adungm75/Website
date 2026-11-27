# ADR 0006: Đăng nhập qua một cổng duy nhất và các lựa chọn của Bản 1

- Ngày: 27/11/2026
- Trạng thái: Chấp nhận (cài đặt ở Bản 1, US-05 đến US-11)

## Bối cảnh

`HUONG_DAN_XAY_DUNG.md` mục 8.1 và mục 9 yêu cầu đăng nhập bằng email, số điện thoại, Google, Microsoft; giới hạn số lần sai; thông báo lỗi tiếng Việt; không lộ email nào đã đăng ký. Better Auth 1.7.25 lo phần lớn việc đăng nhập nhưng không tự làm đúng các điểm trên, và đặc tả chưa nói rõ vài tình huống (đăng ký lại, quản trị viên, email của Microsoft).

## Quyết định

1. **Mọi `/api/auth/*` đi qua `auth.gateway.ts`** trước khi tới Better Auth. Cổng này chuẩn hóa email (chữ thường) và số điện thoại (E.164), đếm lần sai mật khẩu hoặc mã theo từng tài khoản bằng `Clock` (khóa 15 phút sau 5 lần sai), dịch lỗi sang `{ error: { code, message } }` tiếng Việt, và trả cùng một phản hồi cho email đã hoặc chưa đăng ký. Test dùng `FakeClock`, không phải chờ 15 phút thật.
2. **Tài khoản đăng ký bằng số điện thoại lưu `email = NULL`.** Cột `email` đã cho phép rỗng và duy nhất khi có (ADR 0003). OTP SMS ở chế độ `SMS_PROVIDER=fake` chỉ ghi ra log.
3. **Đăng ký lại trên tài khoản chưa xác minh** thì thay mật khẩu và họ tên bằng lần đăng ký mới, để người lạ không chiếm trước một email chưa xác minh. Tài khoản đã xác minh thì không bị đụng tới. *Sửa ngày 28/11/2026 (ADR 0008):* mật khẩu và họ tên chỉ được áp sau khi trình duyệt đã đăng ký nhập đúng mã, không áp ngay lúc đăng ký.
4. **Quản trị viên là chủ email `ADMIN_EMAIL` đã xác minh**; vai trò được nâng lúc tạo phiên. Email chưa xác minh không đủ để thành quản trị viên.
5. **Email của tenant Microsoft do trường cấp (khớp `MICROSOFT_TENANT_ID`) được coi là đã xác minh.** Tenant khác bị từ chối (kiểm `tid`). Liên kết hai cách đăng nhập vào một tài khoản chỉ khi email đã xác minh.
6. **OAuth chỉ xin `openid email profile`, có `state` và PKCE.** Chưa cấu hình khóa thì ẩn nút tương ứng. Trường phổ thông ẩn nút Microsoft; chưa có công tắc bật lại.
7. **`/dev/dang-nhap-nhanh` chỉ có trong giao diện khi chạy dev** (`createRoutes({ dev: import.meta.env.DEV })`); bản build production không có đường dẫn này. Trang chỉ gọi lại API đăng nhập thường với tài khoản mẫu, máy chủ không có cửa sau nào khác.
8. **E2E dùng CSDL riêng `thi_trac_nghiem_e2e`** (API cổng 3100, web cổng 5174), được xóa và nạp lại dữ liệu mẫu mỗi lần chạy, nên không đụng vào dữ liệu phát triển.

## Hệ quả

- Thêm cách đăng nhập mới chỉ cần thêm luật vào bảng `RULES` của cổng, không sửa nơi khác.
- Cổng đếm cả những lần thử chưa có kết quả (`hold`), nên hàng loạt yêu cầu song song không vượt quá 5 lần thử; và giới hạn mỗi địa chỉ hoặc số điện thoại tối đa 5 mã được gửi trong 15 phút (đăng ký, gửi mã xác minh, quên mật khẩu, OTP SMS). Giới hạn này áp dụng như nhau cho địa chỉ đã hoặc chưa đăng ký.
- Bộ đếm số lần sai nằm trong bộ nhớ máy chủ (`attempt-limiter.ts`): khởi động lại máy chủ thì bộ đếm về 0 và chạy nhiều máy chủ song song thì không chia sẻ. Chấp nhận được với một máy chủ; phải đổi sang lưu CSDL nếu mở rộng.
- Đăng nhập Google và Microsoft mới được kiểm thử với máy chủ nhà cung cấp giả lập; chưa thử với khóa thật.
- Khi có giới hạn tần suất theo IP phải thêm `trust proxy` (ghi ở `PROGRESS.md`, Bản 7).
