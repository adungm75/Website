# ADR 0008: Nhập danh sách lớp và tài khoản chờ kích hoạt (US-15)

- Ngày: 28/11/2026
- Trạng thái: Chấp nhận

## Bối cảnh

`HUONG_DAN_XAY_DUNG.md` mục 8.2 yêu cầu: người dạy nhập danh sách người học bằng file Excel; người chưa có tài khoản thì tạo dòng `NGUOI_DUNG` chờ kích hoạt, và khi người đó đăng nhập bằng email trùng thì tự gắn vào dòng đó. Đặc tả chưa nói rõ dạng file, cách khớp tài khoản, và cách "tự gắn" hoạt động với Better Auth. Better Auth chỉ tự gắn Google hoặc Microsoft vào một dòng có sẵn khi email của dòng đó đã xác minh (`requireLocalEmailVerified`). Test của US-07 cố ý giữ quy tắc này, để người lạ không đặt sẵn mật khẩu trên email của người khác.

## Quyết định

1. **File:** chỉ nhận `.xlsx`, đọc bằng ExcelJS (mục 3.1). Sheet đầu tiên được dùng; dòng không trống đầu tiên là tên cột.
   - Tên cột không phân biệt dấu và chữ hoa, chữ thường.
   - Cột bắt buộc: Họ tên, và Mã hoặc Email. Cột tùy chọn: Ngày sinh, Lớp gốc.
   - File tối đa 1000 dòng, 2 MB.
   - File được gửi dạng nhị phân (`express.raw`), không cần thư viện multipart.
2. **Dòng lỗi** được báo theo số hàng đúng như Excel hiển thị và không được nhập; các dòng đúng vẫn được nhập.
3. **Khớp tài khoản:** theo email (đã xác minh hay chưa) hoặc theo mã.
   - Email và mã trỏ vào hai tài khoản khác nhau thì báo lỗi dòng.
   - Tài khoản khớp mà không phải người học thì báo lỗi dòng.
   - Tài khoản có sẵn chỉ được điền những trường đang trống (mã, ngày sinh, lớp gốc); không ghi đè.
   - Khớp theo mã mà email trong file khác email của tài khoản thì báo lỗi dòng (nhiều khả năng nhầm người).
   - Khớp một email **chưa xác minh** (ai đó đã đăng ký mà chưa nhập mã): dòng đó chưa thuộc về ai. Hệ thống chuyển nó thành dòng chờ kích hoạt: xóa mật khẩu và phiên chưa dùng được, lấy họ tên theo file, coi email là đã xác minh.
4. **Tài khoản chờ kích hoạt** là dòng `NGUOI_DUNG` không có dòng `TAI_KHOAN_LIEN_KET` nào, nên chưa có cách đăng nhập. Nếu dòng có email thì email được lưu là **đã xác minh**, vì trường cung cấp địa chỉ đó (giống quy tắc tenant Microsoft ở ADR 0006). Nhờ vậy, lần đăng nhập Google hoặc Microsoft đầu tiên bằng đúng email ấy sẽ gắn vào dòng này.
5. **Đăng ký bằng email và mật khẩu không sửa gì vào dòng chưa có chủ** (dòng chưa xác minh hoặc dòng chờ kích hoạt) cho tới khi nhập đúng mã.
   - Họ tên và băm mật khẩu được giữ tạm trong bộ nhớ máy chủ, hết hạn sau 24 giờ theo `Clock`. Yêu cầu tạm được gắn với trình duyệt đã đăng ký bằng cookie ngẫu nhiên `signup_claim` (HttpOnly, SameSite=Lax; máy chủ chỉ lưu SHA-256 của nó). Lưu trong bộ nhớ giống bộ đếm lần sai, vì hệ thống chạy một tiến trình (mục 8.5). Máy chủ khởi động lại thì mất các yêu cầu đang chờ, và lần nhập mã sau sẽ không giữ mật khẩu nào. Không dùng bảng `MA_XAC_MINH`, vì Better Auth tự xóa dòng ở đó theo giờ thật.
   - Mọi lần đăng ký bằng email đều lưu như vậy, kể cả lần tạo dòng mới.
   - Khi `/email-otp/verify-email` thành công:
     - Có yêu cầu của chính trình duyệt này: áp yêu cầu đó.
     - Chỉ có một yêu cầu (đọc mã trên máy khác): áp yêu cầu đó.
     - Có nhiều yêu cầu mà không cái nào của trình duyệt này, hoặc mọi yêu cầu đã hết hạn: không giữ mật khẩu nào, kể cả mật khẩu lưu lúc tạo dòng. Người nhập mã vẫn được đăng nhập và đặt mật khẩu sau.
     - Một trình duyệt chỉ giữ cookie của lần đăng ký gần nhất. Đăng ký hai địa chỉ liền nhau trên cùng trình duyệt thì địa chỉ đầu rơi vào quy tắc "một yêu cầu hoặc không giữ mật khẩu".
   - Dòng chờ kích hoạt giữ họ tên do trường nhập.
   - Người chỉ biết email không làm hỏng được dòng chờ kích hoạt: dòng vẫn "đã xác minh", nên Google hoặc Microsoft vẫn gắn được.
6. **Thêm theo lớp gốc:** thêm mọi người học có `lop_goc` trùng. Không có ai thì trả 404. `GET /api/home-classes` trả danh sách lớp gốc để gợi ý.

## Hệ quả

- Giao diện đánh dấu "Chờ kích hoạt" cho thành viên chưa đăng nhập lần nào.
- **Đóng một lỗ hổng của Bản 1:** trước đây, đăng ký lại trên dòng chưa xác minh ghi mật khẩu ngay. Kẻ biết email có thể đăng ký ngay sau chủ thật; khi chủ thật nhập mã mới thì tài khoản mang mật khẩu của kẻ đó. Nay mật khẩu chỉ được áp theo quy tắc ở điểm 5.
- Kho yêu cầu tạm giữ tối đa 10 000 địa chỉ, vượt thì bỏ địa chỉ chờ lâu nhất, để một loạt đăng ký giả không làm đầy bộ nhớ.
- Giữa lúc Better Auth đánh dấu email đã xác minh và lúc mật khẩu tranh chấp bị xóa có một khoảng vài mili giây. Trên thực tế không khai thác được nên chấp nhận.
- Mỗi hàng của file được ghi riêng, không gói trong một transaction xuyên hai module. Nếu bước thêm vào lớp lỗi sau khi đã tạo dòng chờ kích hoạt, lần tải lại sau sẽ khớp dòng đó theo email hoặc mã và thêm vào lớp.
- Người dạy nào cũng thấy danh sách lớp gốc của cả trường và thêm được cả lớp gốc vào lớp của mình, rồi xem email và mã của những người học đó. Đây là đúng tiêu chí 4 của US-15 và chỉ dành cho cán bộ của trường.
- Kết quả nhập (đã thêm hay tạo mới) cho người dạy biết một email đã có tài khoản hay chưa. Điều này chấp nhận được vì chỉ cán bộ mới gọi được API này.
- Nếu `ADMIN_EMAIL` nằm trong danh sách lớp, lần đăng nhập Google đầu tiên của chủ địa chỉ đó sẽ gắn vào dòng chờ kích hoạt rồi được nâng làm quản trị viên. Kết quả vẫn đúng người.
- **Hạn chế:** dòng chờ kích hoạt **không có email** chỉ gắn được khi có cách khớp theo mã, mà đặc tả chưa yêu cầu. Khi người đó tự đăng ký rồi nhập cùng mã ở trang tài khoản, mã sẽ bị báo trùng.
- ExcelJS 4.4.0 kéo theo `uuid` < 11.1.1 (cảnh báo mức trung bình GHSA-w5hq-g745-h8pq, chỉ ảnh hưởng v3/v5/v6 khi truyền `buf`). ExcelJS chỉ dùng v4 nên không bị ảnh hưởng; đã ghi ở `docs/risks.md`.
