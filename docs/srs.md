# Đặc tả yêu cầu phần mềm (SRS)

Website quản lý thi trắc nghiệm tích hợp AI giám sát — đồ án môn Công nghệ phần mềm.

- Nguồn: `HUONG_DAN_XAY_DUNG.md` (viết tắt **HD**). Các quyết định ở HD mục 2 là đã chốt, không đổi.
- Mỗi yêu cầu chức năng là một **user story** có mã `US-xx`, story point (thang Fibonacci) và tiêu chí chấp nhận dạng **Cho – Khi – Thì**.
- Tiêu chí được viết hoặc làm rõ thêm khi bắt đầu làm story đó; mọi thay đổi ghi ở mục 8.

## 1. Phạm vi

Một website tiếng Việt cho **một** trường đại học hoặc trường phổ thông. Người dạy tạo đề (soạn tay, dán văn bản, tải Word/Excel, hoặc nhờ trợ lý AI) và lên lịch ca thi. Người học làm bài trắc nghiệm trên máy tính hoặc điện thoại. Hệ thống giám sát bằng sự kiện trình duyệt và webcam (AI chạy trên trình duyệt), cảnh báo 3 lần, dừng bài ở lần vi phạm thứ 4, chấm điểm tự động. Người dạy giám sát trực tiếp trên máy tính hoặc điện thoại.

Trong phạm vi: trình duyệt Chrome, Edge trên máy tính; Safari trên iPhone, Chrome trên Android; khoảng 100 người thi cùng lúc; chỉ câu trắc nghiệm 4 loại (một đáp án, nhiều đáp án, kéo thả, nối cặp); giao diện tiếng Việt dùng tốt từ 360 px.

Ngoài phạm vi: ứng dụng di động riêng; câu tự luận; nhận dạng danh tính bằng khuôn mặt; watermark, chặn sao chép hay in; nhiều trường trong một bản cài đặt.

## 2. Tác nhân

| Tác nhân | Mô tả |
|---|---|
| Người học | Sinh viên (đại học) hoặc học sinh (phổ thông). Tài khoản mới mặc định là người học |
| Người dạy | Giảng viên hoặc giáo viên; quyền do quản trị viên cấp |
| Quản trị viên | Quản lý tài khoản, học vụ, cấu hình hệ thống |
| Phụ huynh | Không có tài khoản; xác nhận đồng ý giám sát cho học sinh dưới 16 tuổi qua liên kết trong email |
| Hệ thống | Vòng lặp nền 30 giây: thông báo, tự nộp bài quá hạn, dọn ảnh |

Use case "Làm bài thi" luôn **include** "Giám sát hành vi"; "Tạo đề bằng AI" và "Nhập đề từ file" **extend** "Tạo đề thi" (sơ đồ trong `docs/design.md`).

## 3. Yêu cầu chức năng

### Bản 0 – Nền tảng (8 điểm)

#### US-01 · Khung dự án và công cụ chất lượng (2)
Là người phát triển, tôi muốn một monorepo có kiểm tra tự động để mọi thay đổi về sau đều được kiểm chứng theo cùng một cách.
1. *Cho* repo vừa tải về và đã `npm ci`, *khi* chạy `npm run lint && npm run typecheck && npm test`, *thì* cả ba lệnh đạt.
2. *Cho* một thay đổi được đẩy lên nhánh `main` hoặc một pull request, *khi* CI chạy, *thì* CI thực hiện lint, typecheck, test (có MySQL) và build; E2E chỉ chạy trên `main`.

#### US-02 · Cơ sở dữ liệu đầy đủ và dữ liệu mẫu khung (2)
Là người phát triển, tôi muốn toàn bộ bảng của HD mục 6 có sẵn từ đầu để các bản sau không phải đổi cấu trúc lớn.
1. *Cho* một CSDL MySQL 8 trống, *khi* chạy `npm run db:deploy`, *thì* có đúng 24 bảng của HD mục 6.1 với tên bảng và cột tiếng Việt không dấu.
2. *Cho* dữ liệu thời gian bất kỳ, *khi* lưu rồi đọc lại, *thì* giá trị trong CSDL là giờ UTC, không phụ thuộc múi giờ của máy.
3. *Cho* CSDL đã có cấu trúc, *khi* chạy `npm run seed` nhiều lần, *thì* có đúng một cấu hình trường, một năm học, một kì học đang học và một môn học (không trùng).
4. *Cho* hai tài khoản, *khi* tạo trùng email hoặc trùng mã số, *thì* bị từ chối; nhiều tài khoản không có email vẫn tạo được.

#### US-03 · Khung máy chủ (2)
Là người phát triển, tôi muốn máy chủ có sẵn cấu trúc module, xử lý lỗi thống nhất và đồng hồ giả được để viết nghiệp vụ dễ test.
1. *Cho* máy chủ và CSDL đang chạy, *khi* gọi `GET /api/health`, *thì* nhận 200 `{ status: "ok", database: "ok" }`; khi CSDL không tới được thì nhận 503 `{ status: "degraded", database: "down" }`.
2. *Cho* máy chủ đang chạy, *khi* gọi `GET /api/time`, *thì* nhận giờ máy chủ dạng ISO-8601 UTC và mili giây, kèm `Cache-Control: no-store`.
3. *Cho* một yêu cầu gây lỗi (không tìm thấy, dữ liệu sai, lỗi bất ngờ), *khi* máy chủ trả lời, *thì* thân trả lời luôn có dạng `{ error: { code, message, details? } }` với `message` tiếng Việt và không lộ chi tiết nội bộ.
4. *Cho* một service dùng thời gian, *khi* test thay `Clock` bằng `FakeClock`, *thì* kết quả theo đúng giờ giả.
5. *Cho* máy chủ đang chạy, *khi* trình duyệt mở kết nối Socket.IO tại `/socket.io`, *thì* kết nối thành công.

#### US-04 · Khung giao diện (2)
Là người dùng, tôi muốn giao diện có sẵn bố cục và đường dẫn để mỗi màn hình về sau chỉ cần điền nội dung.
1. *Cho* bất kỳ đường dẫn nào ở HD mục 10.4, *khi* mở nó, *thì* thấy một trang có tiêu đề đúng tên màn hình và tiêu đề tab "<tên> · Thi trắc nghiệm".
2. Người chưa đăng nhập thấy logo Quizz AI, giới thiệu và biểu mẫu đăng nhập ngay trên trang chủ. Người đã đăng nhập được chuyển tới trang chính theo vai trò.
3. *Cho* màn hình của người dạy, *khi* xem trên máy tính, *thì* có thanh bên với Trang chủ, Lớp học, Ngân hàng câu hỏi, Đề thi, Ca thi, Báo cáo (quản trị thêm Người dùng, Học vụ, Hệ thống); trên màn hình hẹp thanh bên thành ngăn kéo.
4. *Cho* màn hình của người học, *khi* xem trên điện thoại, *thì* có thanh tab dưới cùng Lịch thi, Lớp, Kết quả, Tài khoản, mỗi tab cao ít nhất 44 px; trên máy tính là thanh ngang phía trên.
5. *Cho* màn hình làm bài, *khi* mở, *thì* không có bất kỳ điều hướng nào.
6. *Cho* loại trường là phổ thông, *khi* lấy tên gọi từ bảng tên gọi, *thì* nhận "Học sinh", "Giáo viên", "Lớp chủ nhiệm", "Mã học sinh" và 2 học kì; đại học nhận "Sinh viên", "Giảng viên", "Lớp sinh hoạt", "Mã sinh viên" và 3 học kì.
7. *Cho* màn hình rộng 360 px, *khi* mở các trang, *thì* không tràn ngang và không có lỗi truy cập nghiêm trọng (axe).

### Bản 1 – Tài khoản (23 điểm)

#### US-05 · Đăng ký và đăng nhập bằng email, mật khẩu (5)
Là người dùng, tôi muốn tạo tài khoản bằng email và mật khẩu để dùng hệ thống khi không có Google hay Microsoft.
1. *Cho* một email chưa dùng, *khi* đăng ký với mật khẩu hợp lệ, *thì* tài khoản được tạo với vai trò người học và một mã xác minh được gửi tới email đó.
2. *Cho* tài khoản chưa xác minh email, *khi* nhập đúng mã còn hạn, *thì* email được đánh dấu đã xác minh; mã sai hoặc hết hạn thì báo lỗi.
3. *Cho* tài khoản đã có, *khi* đăng nhập đúng email và mật khẩu, *thì* nhận phiên đăng nhập bằng cookie httpOnly, `SameSite=Lax` (thêm `Secure` khi chạy HTTPS).
4. *Cho* mật khẩu đã lưu, *khi* xem CSDL, *thì* chỉ thấy giá trị băm.

#### US-06 · Đăng nhập bằng số điện thoại (3)
Là người dùng không có email, tôi muốn đăng nhập bằng số điện thoại và mật khẩu, xác minh bằng OTP.
1. *Cho* `SMS_PROVIDER=fake`, *khi* yêu cầu OTP cho một số điện thoại, *thì* mã OTP được ghi ra log của máy chủ, không gửi đi đâu.
2. *Cho* OTP đúng và còn hạn, *khi* xác minh, *thì* số điện thoại được đánh dấu đã xác minh và người dùng đăng nhập được.
3. *Cho* một số điện thoại, *khi* nhập sai OTP quá 5 lần trong 15 phút, *thì* bị tạm khóa xác minh.

#### US-07 · Đăng nhập bằng Google, Microsoft và liên kết tài khoản (5)
Là người dùng, tôi muốn đăng nhập bằng tài khoản Google hoặc tài khoản Microsoft của trường để không phải nhớ thêm mật khẩu.
1. *Cho* chưa cấu hình khóa Google (hoặc Microsoft), *khi* mở trang đăng nhập, *thì* nút tương ứng bị ẩn.
2. *Cho* đã cấu hình Microsoft với `MICROSOFT_TENANT_ID`, *khi* một tài khoản thuộc tenant khác đăng nhập, *thì* bị từ chối.
3. *Cho* một tài khoản đã có với email đã xác minh, *khi* đăng nhập bằng Google có cùng email, *thì* hai cách đăng nhập gắn vào cùng một tài khoản.
4. *Cho* luồng OAuth, *khi* kiểm tra yêu cầu, *thì* có dùng `state` và PKCE, chỉ xin quyền `openid email profile`.
5. *Cho* trường phổ thông, *khi* mở trang đăng nhập, *thì* nút "Đăng nhập bằng Google" đứng đầu và nút Microsoft mặc định ẩn.

#### US-08 · Quên mật khẩu và giới hạn tần suất (2)
1. *Cho* một email đã đăng ký, *khi* yêu cầu đặt lại mật khẩu, *thì* nhận thư có mã hoặc liên kết còn hạn; dùng xong thì mã mất hiệu lực.
2. *Cho* một tài khoản, *khi* đăng nhập sai quá 5 lần trong 15 phút, *thì* các lần sau bị từ chối với thông báo thử lại sau.
3. *Cho* một email chưa đăng ký, *khi* yêu cầu đặt lại mật khẩu, *thì* phản hồi giống hệt trường hợp có đăng ký (không lộ email nào tồn tại).

#### US-09 · Vai trò và phân quyền (3)
Là quản trị viên, tôi muốn cấp và thu quyền người dạy để kiểm soát ai được tạo đề.
1. *Cho* tài khoản mới, *khi* xem vai trò, *thì* là người học; tài khoản có email bằng `ADMIN_EMAIL` là quản trị viên.
2. *Cho* quản trị viên ở Q1, *khi* cấp quyền người dạy cho một tài khoản, *thì* tài khoản đó vào được các trang `/gv` và thao tác được ghi `NHAT_KY`.
3. *Cho* người học, *khi* gọi một API chỉ dành cho người dạy hoặc quản trị, *thì* nhận 403; chưa đăng nhập thì nhận 401.

#### US-10 · Trang tài khoản (3)
1. *Cho* người dùng đã đăng nhập, *khi* mở C2, *thì* xem và sửa được họ tên, ngày sinh, mã số; đổi được mật khẩu.
2. *Cho* người dùng, *khi* liên kết thêm Google hoặc Microsoft ở C2, *thì* lần sau đăng nhập được bằng cách đó.
3. *Cho* bất kỳ vai trò nào, *khi* bấm đăng xuất, *thì* phiên bị hủy và quay về trang đăng nhập.

#### US-11 · Cấu hình công khai và ngày sinh ở trường phổ thông (2)
1. *Cho* khách chưa đăng nhập, *khi* gọi `GET /api/config`, *thì* nhận loại trường, tên hệ thống và các cách đăng nhập đang bật, không có thông tin nhạy cảm.
2. *Cho* trường phổ thông và học sinh đăng nhập lần đầu, *khi* vào hệ thống, *thì* phải nhập ngày sinh trước khi dùng tiếp (mã học sinh là tùy chọn).
3. *Cho* môi trường phát triển, *khi* mở `/dev/dang-nhap-nhanh`, *thì* đăng nhập nhanh được bằng tài khoản mẫu; ở production trang này không tồn tại.

### Bản 2 – Học vụ và câu hỏi (37 điểm)

#### US-12 · Cấu hình trường, năm học, kì học, môn học (5)
Là quản trị viên, tôi muốn khai báo học vụ để mọi lớp và ca thi gắn đúng năm học, kì học.
1. *Cho* quản trị viên ở Q2, *khi* chọn loại trường và tên trường, *thì* giao diện mọi người dùng đổi tên gọi theo bảng HD mục 4.
2. *Cho* quản trị viên, *khi* tạo năm học, kì học (thuộc năm học) và môn học, *thì* chúng xuất hiện trong các bộ chọn của người dạy.
3. *Cho* một kì học, *khi* ngày bắt đầu sau ngày kết thúc, *thì* bị từ chối với lỗi chỉ rõ trường sai.
4. *Cho* thay đổi cấu hình trường, *khi* lưu, *thì* ghi `NHAT_KY`.

#### US-13 · Bộ chọn kì học chung (1)
1. *Cho* người dạy, *khi* chọn một kì ở thanh đầu trang, *thì* mọi danh sách lớp, ca thi, kết quả lọc theo kì đó và lựa chọn được nhớ khi chuyển trang.
2. *Cho* kì `da_ket_thuc`, *khi* người dạy thử tạo lớp hoặc giao bài, *thì* bị từ chối; dữ liệu cũ vẫn xem được.

#### US-14 · Lớp học và mã tham gia (5)
Là người dạy, tôi muốn tạo lớp và cho người học tự vào bằng mã.
1. *Cho* người dạy trong kì đang học, *khi* tạo lớp với tên và môn, *thì* lớp có mã tham gia 6–8 ký tự, duy nhất.
2. *Cho* người học ở H2, *khi* nhập đúng mã tham gia, *thì* trở thành thành viên lớp; mã sai thì báo lỗi; đã là thành viên thì không thêm trùng.
3. *Cho* người dạy A, *khi* gọi API của lớp do người dạy B tạo, *thì* nhận 403.
4. *Cho* người dạy, *khi* xóa một thành viên khỏi lớp, *thì* người đó không còn thấy lớp và ca thi của lớp.
5. Quản trị viên chọn người dạy phụ trách khi tạo lớp. Người dạy chỉ tạo lớp cho mình. Xóa lớp chưa có ca trong kì mở giữ nguyên tài khoản người học. Lớp đã có lịch sử được lưu trữ và khôi phục.

#### US-15 · Nhập danh sách người học và thêm theo lớp gốc (5)
1. *Cho* file Excel có mã, họ tên, ngày sinh, email, *khi* người dạy tải lên, *thì* người đã có tài khoản (khớp email đã xác minh hoặc mã) được thêm vào lớp; người chưa có được tạo dòng `NGUOI_DUNG` chờ kích hoạt.
2. *Cho* một dòng chờ kích hoạt có email, *khi* người đó đăng nhập bằng email trùng, *thì* tài khoản tự gắn vào dòng đó và thấy lớp.
3. *Cho* file có dòng lỗi (thiếu họ tên, ngày sinh sai định dạng), *khi* tải lên, *thì* báo lỗi theo số hàng và không nhập các dòng lỗi.
4. *Cho* người dạy chọn một lớp gốc (ví dụ 10A1), *khi* bấm thêm, *thì* mọi người học có lớp gốc đó vào lớp.

#### US-16 · Schema câu hỏi chung (3)
1. *Cho* một câu hỏi thuộc bất kỳ nguồn nào, *khi* kiểm tra bằng schema chung, *thì* áp dụng đủ quy tắc HD mục 7.2 (nội dung không rỗng; đủ số lựa chọn; số đáp án đúng theo loại; chỗ trống khớp đáp án; `correctOrder` là hoán vị đầy đủ; `points > 0`).
2. *Cho* một câu sai, *khi* kiểm tra, *thì* lỗi nêu rõ câu thứ mấy và trường nào sai.
3. *Cho* hai câu có nội dung giống nhau sau khi chuẩn hóa (bỏ khoảng trắng thừa, chữ thường, NFC), *khi* kiểm tra trùng, *thì* được cảnh báo là trùng.

#### US-17 · Ngân hàng câu hỏi (8)
Là người dạy, tôi muốn soạn và quản lý câu hỏi 4 loại theo môn.
1. *Cho* người dạy ở G3, *khi* soạn câu thuộc một trong 4 loại, *thì* có phần xem trước giống cách người học sẽ thấy.
2. *Cho* ngân hàng của một môn, *khi* lọc theo chương, độ khó, loại, nguồn, *thì* danh sách chỉ còn câu khớp.
3. *Cho* một câu, *khi* xóa, *thì* là xóa mềm (`xoa_luc`), câu biến khỏi ngân hàng nhưng các đề và bài làm cũ vẫn nguyên; thao tác ghi `NHAT_KY`.
4. *Cho* một câu trùng nội dung với câu đã có trong môn, *khi* lưu, *thì* được cảnh báo và chọn bỏ qua hoặc vẫn thêm.
5. *Cho* API lấy câu hỏi cho người học, *khi* trả về, *thì* không bao giờ có phần `dap_an`.

#### US-18 · Chấm điểm bốn loại câu (3)
1. *Cho* câu một đáp án, *khi* chọn đúng, *thì* được trọn điểm; sai hoặc bỏ trống được 0.
2. *Cho* câu nhiều đáp án, *khi* chọn đúng tất cả và không chọn sai, *thì* được trọn điểm; ngược lại 0. Nếu bật `partialCredit` thì điểm × max(0, (số đúng đã chọn − số sai đã chọn) / tổng số đúng).
3. *Cho* câu kéo thả hoặc nối cặp, *khi* chấm, *thì* điểm theo tỷ lệ số vị trí (cặp) đúng.
4. *Cho* mọi loại, *khi* chấm, *thì* điểm làm tròn 2 chữ số; tổng điểm bài = tổng điểm các câu.

#### US-19 · Xáo trộn có khóa vị trí (2)
1. *Cho* cùng danh sách và cùng seed, *khi* gọi `shuffleWithLocks`, *thì* kết quả luôn giống nhau.
2. *Cho* lựa chọn có `locked: true`, *khi* xáo trộn, *thì* nó giữ nguyên vị trí; các lựa chọn khác được xáo.
3. *Cho* một bài thi, *khi* tạo, *thì* thứ tự câu và lựa chọn được sinh một lần và lưu trong `hoan_vi`.

#### US-20 · Đề thi (5)
1. *Cho* người dạy ở G6, *khi* chọn câu từ ngân hàng, *thì* đề có các câu theo thứ tự và mỗi câu có điểm riêng (mặc định `diem_mac_dinh`).
2. *Cho* yêu cầu rút ngẫu nhiên N câu theo chương và độ khó, *khi* ngân hàng đủ câu, *thì* đề nhận đúng N câu khớp; không đủ thì báo số còn thiếu.
3. *Cho* đề đã có ca thi bắt đầu, *khi* thử sửa câu, *thì* bị từ chối và được gợi ý nhân bản để sửa.
4. *Cho* một đề, *khi* nhân bản, *thì* có đề mới ở trạng thái nháp với cùng câu và điểm.
5. Người tạo đề hoặc quản trị viên có thể xóa đề chưa có ca, giữ nguyên ngân hàng câu hỏi. Đề đã có ca chỉ được lưu trữ. Cấm lưu trữ lớp hoặc đề còn ca chưa kết thúc hoặc bài đang làm.

### Bản 3 – Ca thi và làm bài (45 điểm)

#### US-21 · Trạng thái ca thi và hạn nộp (3)
1. *Cho* ca thi có giờ giao, mở, đóng, *khi* gọi `getSessionState(caThi, now)`, *thì* nhận `chua_giao` → `da_giao` → `dang_mo` → `dong_vao_thi` → `da_ket_thuc` đúng theo từng khoảng giờ; có `huy_luc` thì `da_huy`.
2. *Cho* `vao_muon_du_gio = true`, *khi* vào thi lúc bất kỳ trong khoảng mở, *thì* `han_nop = bat_dau + thoi_luong`.
3. *Cho* `vao_muon_du_gio = false`, *khi* vào thi muộn, *thì* `han_nop = min(bat_dau + thoi_luong, dong_luc)`.
4. *Cho* lịch có giờ giao sau giờ mở, hoặc giờ mở không trước giờ đóng, hoặc thời lượng ≤ 0, *khi* lưu, *thì* bị từ chối.
5. *Cho* ca thi đã qua giờ đóng và không còn bài `dang_lam`, *khi* hỏi trạng thái, *thì* là `da_ket_thuc` dù chưa tới `dong_luc + thoi_luong`.

#### US-22 · Lên lịch ca thi (8)
Là người dạy, tôi muốn giao một đề cho một hay nhiều lớp với lịch và cấu hình riêng.
1. *Cho* người dạy ở G7 chọn 2 lớp, *khi* lưu, *thì* có 2 ca thi, mỗi ca gắn một lớp.
2. *Cho* biểu mẫu G7, *khi* mở, *thì* các mặc định đã điền sẵn: vào muộn vẫn đủ thời lượng, 1 lần làm, xáo trộn câu và đáp án, xem lại `chi_diem` kèm "mở bài làm và đáp án sau K giờ hoặc ngày kể từ khi ca kết thúc" (K do người dạy đặt; mặc định 1 ngày), cả hai thiết bị, giám sát bật với mọi loại vi phạm phát hiện được trên thiết bị đó (01 đến 05, 07 đến 10; không có loại 06).
3. *Cho* các giờ đang nhập, *khi* thay đổi, *thì* dải thời gian xem trước hiện giờ giao, giờ mở, giờ đóng và lúc bài cuối cùng phải nộp; lỗi ràng buộc giờ hiện ngay.
4. *Cho* ca thi chưa tới giờ mở, *khi* sửa lịch, *thì* sửa tự do; sau giờ mở chỉ được lùi giờ đóng. Mọi thay đổi ghi `NHAT_KY`.
5. *Cho* một ca thi, *khi* hủy, *thì* người học không còn thấy nút Vào thi và thao tác ghi `NHAT_KY`.

#### US-23 · Vòng lặp nền (5)
1. *Cho* ca thi vừa tới giờ giao và chưa thông báo, *khi* vòng lặp chạy, *thì* cả lớp nhận thông báo trong web và email đúng một lần dù vòng lặp chạy nhiều lần.
2. *Cho* ca thi còn ≤ 15 phút tới giờ mở, *khi* vòng lặp chạy, *thì* gửi nhắc "sắp mở" đúng một lần.
3. *Cho* bài `dang_lam` có `now > han_nop_luc + 60 giây`, *khi* vòng lặp chạy, *thì* bài được nộp bằng đáp án đã tự lưu với `cach_nop = may_chu` và được chấm.
4. *Cho* đồng hồ giả, *khi* tua thời gian qua các mốc, *thì* thông báo và tự nộp chậm không quá 1 phút so với mốc.

#### US-24 · Thông báo trong web và email (3)
1. *Cho* người dùng có thông báo mới, *khi* đang mở web, *thì* chuông ở thanh đầu trang hiện chấm và thông báo tới qua Socket.IO không cần tải lại.
2. *Cho* danh sách thông báo, *khi* đánh dấu đã đọc, *thì* chấm biến mất.
3. *Cho* môi trường phát triển, *khi* hệ thống gửi email, *thì* thư xuất hiện ở Mailpit; không có SMTP thì nội dung thư được ghi ra log.

#### US-25 · Lịch thi của người học (3)
1. *Cho* ca thi đã tới giờ giao của lớp mà người học là thành viên, *khi* mở H1, *thì* thấy ca thi trong nhóm đang mở, sắp tới hoặc đã làm; ca chưa tới giờ giao thì không thấy.
2. *Cho* H1, *khi* lọc theo kì, *thì* chỉ còn ca thi của kì đó.
3. *Cho* H1 không có ca thi nào, *khi* mở, *thì* thấy trạng thái trống kèm gợi ý vào lớp bằng mã.

#### US-26 · Chuẩn bị và vào thi (5)
1. *Cho* ca thi `da_giao` chưa tới giờ mở, *khi* mở H3, *thì* nút Vào thi bị khóa và có đếm ngược tới giờ mở; tới giờ mở nút tự bật.
2. *Cho* ca thi `dang_mo`, người học thuộc lớp, còn lượt làm, thiết bị hợp lệ, *khi* bấm Vào thi, *thì* tạo `BAI_THI` với `hoan_vi`, `han_nop_luc`, `thiet_bi` và nhận đề không kèm đáp án.
3. *Cho* đã có bài `dang_lam`, *khi* vào lại (tải lại trang), *thì* nhận lại đúng bài đó với các câu đã lưu.
4. *Cho* ca thi đặt `chi_may_tinh`, *khi* vào thi bằng điện thoại, *thì* bị chặn với lời giải thích.
5. *Cho* ngoài giờ mở, hết lượt làm hoặc không thuộc lớp, *khi* gọi API vào thi, *thì* bị từ chối.
6. Mỗi bài chỉ có một phiên làm việc. Khi chuyển thiết bị, kiểm tra lại điều kiện tham gia, giữ hạn nộp, đáp án đã lưu và số vi phạm. Giám thị xem được thời điểm và loại thiết bị trước, sau khi chuyển.

#### US-27 · Làm bài trên máy tính và điện thoại (8)
1. *Cho* H4, *khi* mở, *thì* mỗi trang một câu, có đồng hồ đếm ngược theo giờ máy chủ, trạng thái lưu, chip "Cảnh báo x/3".
2. *Cho* máy tính, *khi* làm bài, *thì* có bảng câu hỏi 5 cột bên phải với 4 trạng thái (đã làm, chưa làm, đánh dấu xem lại, đang xem), phím ←/→ chuyển câu, 1–4 hoặc A–D chọn đáp án, nút Nộp bài ở thanh trên.
3. *Cho* điện thoại, *khi* làm bài, *thì* thanh trên không có nút Nộp bài; bảng câu hỏi 6 cột mở từ dưới lên và là chỗ duy nhất có nút Nộp bài.
4. *Cho* câu kéo thả trên điện thoại, *khi* chạm chọn thẻ rồi chạm chỗ đặt, *thì* thẻ vào đúng chỗ; sắp xếp có nút lên/xuống; nối cặp dùng danh sách chọn.
5. *Cho* người học chỉnh giờ trên máy, *khi* làm bài, *thì* thời gian còn lại không đổi (tính theo độ lệch với giờ máy chủ).
6. *Cho* chế độ tối, *khi* bấm một nút, *thì* giao diện làm bài đổi sáng/tối.

#### US-28 · Tự lưu và mất mạng (5)
1. *Cho* người học chọn đáp án, *khi* chưa có mạng hoặc chưa tới chu kỳ gửi, *thì* đáp án đã được lưu cục bộ ngay.
2. *Cho* đang có mạng, *khi* qua 10 giây hoặc đổi câu, *thì* đáp án được gửi lên máy chủ và hiện "Đã lưu lúc hh:mm".
3. *Cho* mất mạng giữa bài, *khi* làm tiếp rồi có mạng lại, *thì* đáp án mới nhất (theo `luu_luc`) được đồng bộ, không mất câu nào, và không bị tính vi phạm.
4. *Cho* mất mạng, *khi* đang làm bài, *thì* hiện dải "Mất kết nối, đáp án vẫn được lưu trên máy" và đồng hồ vẫn chạy.

#### US-29 · Nộp bài và hết giờ (3)
1. *Cho* người học bấm Nộp bài, *khi* hộp xác nhận hiện ra, *thì* nêu số câu chưa làm và số câu đánh dấu xem lại; xác nhận thì bài được nộp và chấm trong 5 giây.
2. *Cho* còn 5 phút, *khi* đồng hồ chạy tới, *thì* đồng hồ đổi màu vàng và có thông báo "Còn 5 phút".
3. *Cho* đồng hồ về 0 mà chưa nộp, *khi* trang còn mở, *thì* trình duyệt tự nộp (`cach_nop = het_gio`) và hiện "Hết giờ, bài đã được nộp tự động".
4. *Cho* bài đã nộp, *khi* gửi thêm đáp án hoặc nộp lại, *thì* bị từ chối.

#### US-30 · Kết quả và xem lại (2)
1. *Cho* chế độ xem lại `khong`, `chi_diem`, `bai_lam`, `bai_lam_va_dap_an`, *khi* người học mở H5, *thì* thấy đúng mức thông tin của chế độ đó.
2. *Cho* chế độ `bai_lam_va_dap_an` nhưng ca thi chưa kết thúc, *khi* mở H5, *thì* chưa thấy đáp án đúng; sau khi ca kết thúc mới thấy.
3. *Cho* ca thi đặt "mở bài làm và đáp án sau K" (giờ hoặc ngày, tính từ giờ ca kết thúc theo `Clock` của máy chủ, không dùng bộ đếm giờ), *khi* người học mở H5 trước thời điểm đó, *thì* chỉ thấy điểm; từ thời điểm đó thấy cả bài làm và đáp án đúng. Không đặt K thì giữ mức xem lại của ca thi.
4. *Cho* người học A, *khi* gọi kết quả bài của người học B, *thì* nhận 403.

### Bản 4 – Giám sát trình duyệt (32 điểm)

#### US-31 · Thu sự kiện trình duyệt (5)
1. *Cho* người học đang làm bài trên máy tính, *khi* chuyển tab, thu nhỏ, mất tiêu điểm, chuột rời vùng thi, bấm PrintScreen hoặc thoát toàn màn hình, *thì* trình duyệt gửi sự kiện loại 04, 05, 07, 08, 09, 10 tương ứng.
2. *Cho* điện thoại, *khi* trang bị ẩn (về màn hình chính, mở ứng dụng khác, khóa máy), *thì* gửi một sự kiện loại 05 (dùng `visibilitychange`).
3. Với ca bắt buộc toàn màn hình, chặn thiết bị không hỗ trợ ở bước chuẩn bị. Che đề khi chưa bật hoặc đã thoát toàn màn hình trên cả hai loại thiết bị. Trên điện thoại, che đề khi mất tiêu điểm và gửi sự kiện 05 nếu phát hiện cửa sổ thu nhỏ kéo dài. Trình duyệt không đảm bảo phát hiện mọi lớp phủ hay thao tác chụp màn hình của hệ điều hành.
4. *Cho* trang thi đang mở, *khi* chạy, *thì* gửi tín hiệu mỗi 10 giây; mất tín hiệu quá 30 giây thì máy chủ ghi nhận bất thường.

#### US-32 · Máy trạng thái vi phạm bốn bước (5)
1. *Cho* bài có 0 vi phạm, *khi* có lần lượt 4 sự kiện được tính cách nhau hơn 3 giây, *thì* mức lần lượt là 1 (nhắc nhở), 2 (cảnh báo), 3 (báo đỏ), 4 (dừng thi và tự nộp phần đã làm).
2. *Cho* nhiều sự kiện của cùng một bài trong 3 giây, *khi* xử lý, *thì* chỉ tính 1 lần nhưng lưu đủ sự kiện thô trong `chi_tiet`.
3. *Cho* sự kiện loại 01 đến 05 và 07 đến 10, *khi* xử lý với cấu hình mặc định, *thì* được tính vào bộ đếm (người dạy tắt được từng loại ở G7); không có loại 06: mất mạng không phải vi phạm. Loại không phát hiện được trên thiết bị (08 và 09 trên điện thoại, 10 trên iPhone) thì không có sự kiện nào.
4. *Cho* trình duyệt gửi kèm số đếm tự bịa, *khi* máy chủ xử lý, *thì* bộ đếm chỉ theo máy chủ.
5. *Cho* bài ở mức 3, *khi* người học nộp hoặc hết giờ, *thì* bài kết thúc bình thường.

#### US-33 · Bốn mức vi phạm trên giao diện người học (5)
1. *Cho* vi phạm lần 1, *khi* xảy ra, *thì* hiện thông báo nổi tự ẩn sau 5 giây và chip "Cảnh báo 1/3".
2. *Cho* vi phạm lần 2, *khi* xảy ra, *thì* hiện hộp thoại viền vàng (`role="alertdialog"`) có lý do, giờ, ảnh bằng chứng nếu có; phải bấm "Đã hiểu".
3. *Cho* vi phạm lần 3, *khi* xảy ra, *thì* hiện hộp viền đỏ ghi "Lần vi phạm tiếp theo sẽ dừng bài" (không đổi cả màn hình sang đỏ); phải bấm "Tôi đã hiểu, làm bài tiếp".
4. *Cho* vi phạm lần 4, *khi* xảy ra, *thì* thay màn hình làm bài bằng trang "Bài thi đã dừng" có giờ nộp, số câu đã làm và danh sách các lần vi phạm.
5. *Cho* trường phổ thông, *khi* hiện các câu trên, *thì* chữ "giảng viên" được thay bằng "giáo viên".

#### US-34 · Giám sát trực tiếp trên máy tính (8)
Là người dạy, tôi muốn thấy ngay ai đang vi phạm để xử lý kịp.
1. *Cho* người dạy mở G8, *khi* trang tải, *thì* thấy 5 ô tổng hợp (Đang làm, Đã nộp, Chưa vào, Bị dừng, Cần chú ý) và lưới thẻ người học xếp theo rủi ro.
2. *Cho* một vi phạm vừa được ghi, *khi* người dạy đang mở G8, *thì* thẻ và danh sách "Sự kiện mới" cập nhật trong dưới 2 giây.
3. *Cho* lưới người học, *khi* lọc (Tất cả, Cần chú ý, Bị dừng, Đã nộp) hoặc tìm theo tên, mã, *thì* chỉ còn người khớp.
4. *Cho* một người học được chọn, *khi* xem ngăn chi tiết, *thì* thấy nhật ký vi phạm mới nhất ở trên, có ảnh bằng chứng thu nhỏ.
5. *Cho* người dạy A, *khi* mở G8 của ca thi thuộc lớp người dạy B, *thì* bị từ chối.

#### US-35 · Giám sát trên điện thoại (3)
1. *Cho* người dạy mở G8 trên điện thoại, *khi* trang tải, *thì* thấy 4 ô tổng hợp, danh sách một cột xếp theo rủi ro và thanh dưới 3 mục (Người học, Sự kiện, Âm báo).
2. *Cho* một người học trong danh sách, *khi* bấm, *thì* ngăn chi tiết mở toàn màn hình với đủ nhật ký, ảnh, Gỡ, Cộng thêm phút, Mở lại bài.

#### US-36 · Gỡ vi phạm, mở lại bài, cộng thêm phút (3)
1. *Cho* một vi phạm được tính, *khi* người dạy gỡ (kèm lý do tùy chọn), *thì* `so_vi_pham − 1`, vi phạm thành `da_go`, người học thấy số mới ngay, ghi `NHAT_KY`.
2. *Cho* bài `bi_dung`, *khi* người dạy mở lại (có thể cộng thêm phút), *thì* bài thành `dang_lam`, `so_vi_pham` giữ 3, vi phạm tiếp theo lại dừng bài, ghi `NHAT_KY`.
3. *Cho* bài `dang_lam`, *khi* người dạy cộng 5 phút, *thì* `han_nop_luc` lùi 5 phút, đồng hồ người học cập nhật, ghi `NHAT_KY`.
4. *Cho* bài chưa bị dừng, *khi* xem nút Mở lại bài, *thì* nút bị khóa.

#### US-37 · Âm báo và thông báo đẩy (3)
1. *Cho* người dạy đã bật thông báo đẩy, *khi* có báo đỏ hoặc dừng bài, *thì* nhận thông báo đẩy kể cả khi không mở trang.
2. *Cho* chưa cấu hình VAPID, *khi* dùng hệ thống, *thì* thông báo đẩy tự tắt nhưng vẫn có âm báo và thông báo trong web.
3. *Cho* người dạy dùng iPhone, *khi* mở phần bật thông báo, *thì* thấy hướng dẫn "Thêm vào màn hình chính".
4. *Cho* nút "Âm báo đỏ", *khi* bật/tắt, *thì* trạng thái thể hiện qua `aria-pressed` và được nhớ.

### Bản 5 – AI camera và đồng ý (18 điểm)

#### US-38 · AI camera trên trình duyệt (5)
1. *Cho* camera bật, *khi* không thấy khuôn mặt quá 3 giây, *thì* gửi sự kiện 01; thấy từ 2 khuôn mặt liên tục ≥ 1 giây thì gửi 02; góc quay đầu > 35° quá 3 giây thì gửi 03 (chỉ máy tính).
2. *Cho* AI đang chạy, *khi* xử lý khung hình, *thì* chạy trong Web Worker, không làm đứng giao diện; máy tính 5 khung hình/giây, điện thoại 1–2.
3. *Cho* H3, *khi* kiểm tra camera, *thì* có xem trước và dòng "Thấy 1 khuôn mặt".
4. *Cho* file mô hình, *khi* trang chạy, *thì* tải từ `client/public/models/`, không phụ thuộc CDN.
5. Mã 11 mặc định tắt. Khi chọn mã 11 và bật camera, hệ thống phát hiện điện thoại trong khung hình liên tục 2,5 giây thì gửi sự kiện 11. Máy chủ tính vi phạm và cảnh báo ngay theo quy tắc gộp sự kiện của US-32. Bỏ chọn mã 11 sẽ tắt nhận diện điện thoại.

#### US-39 · Ảnh bằng chứng (5)
1. *Cho* camera bật và có vi phạm, *khi* ghi nhận, *thì* một khung hình JPEG (≤ 640 px, ≤ 100 KB) được tải lên và gắn vào vi phạm đó.
2. *Cho* người học, *khi* xem hộp cảnh báo, trang dừng bài hoặc H5, *thì* thấy ảnh bằng chứng của chính mình.
3. *Cho* người học A, *khi* gọi API ảnh của người học B, *thì* bị từ chối; người dạy không dạy lớp đó cũng bị từ chối.
4. *Cho* một đường dẫn ảnh có chữ ký, *khi* quá 10 phút, *thì* hết hiệu lực.

#### US-40 · Đồng ý giám sát (3)
1. *Cho* người học chưa đồng ý (hoặc nội dung đồng ý đổi phiên bản), *khi* vào thi, *thì* phải qua màn hình đồng ý nêu mục đích, dữ liệu thu, ai được xem, thời hạn lưu và việc MediaPipe gửi số liệu sử dụng cho Google.
2. *Cho* người học không đồng ý, *khi* bấm từ chối, *thì* không vào thi trực tuyến được và thấy hướng dẫn liên hệ người dạy.
3. *Cho* người học đã đồng ý, *khi* rút lại ở C2, *thì* từ ca thi sau camera tắt.

#### US-41 · Đồng ý của phụ huynh (3)
1. *Cho* học sinh dưới 16 tuổi (tính từ `ngay_sinh` lúc vào thi), *khi* nhập email phụ huynh, *thì* phụ huynh nhận thư có liên kết `/dong-y/:token` hạn 7 ngày; CSDL chỉ lưu giá trị băm của token.
2. *Cho* phụ huynh mở liên kết còn hạn, *khi* nhập họ tên, quan hệ và bấm "Tôi đồng ý", *thì* lưu `DONG_Y` (phụ huynh, xác nhận qua email).
3. *Cho* học sinh dưới 16 tuổi chưa có đồng ý của phụ huynh, *khi* vào thi, *thì* camera tắt, chỉ giám sát sự kiện trình duyệt, vẫn làm bài được; G8 hiện nhãn "Camera tắt".
4. *Cho* trường phổ thông và học sinh thiếu ngày sinh, *khi* vào thi, *thì* phải nhập ngày sinh trước.

#### US-42 · Xóa ảnh khi hết kì và đánh giá camera (2)
1. *Cho* kì học `da_ket_thuc`, *khi* vòng lặp nền chạy việc hằng ngày, *thì* ảnh vi phạm của kì đó bị xóa, điểm và lịch sử vẫn giữ.
2. *Cho* thư mục video có nhãn, *khi* chạy `npm run eval:camera`, *thì* in tỷ lệ báo động giả FP/(TP+FP) và bỏ sót FN/(TP+FN) theo từng điều kiện.

### Bản 6 – Nhập đề và trợ lý AI (37 điểm)

#### US-43 · Bộ đọc đề dán văn bản (5)
1. *Cho* văn bản theo quy ước HD mục 8.11 (tiền tố "Câu n." tùy chọn, lựa chọn "A." hoặc "A)", dòng "Đáp án:", "Dap an:", "ANSWER:"), *khi* tách, *thì* được đúng số câu, một đáp án thành `mot_dap_an`, nhiều đáp án thành `nhieu_dap_an`.
2. *Cho* câu thiếu dòng đáp án hoặc đáp án không thuộc lựa chọn, *khi* tách, *thì* lỗi chỉ rõ câu thứ mấy và số dòng trong văn bản gốc.
3. *Cho* dòng "Điểm:", "Chương:", "Độ khó:" và lựa chọn kết thúc bằng "(cố định)", *khi* tách, *thì* các thuộc tính tương ứng được đặt (`locked = true`).

#### US-44 · Bộ đọc Word và Excel (5)
1. *Cho* file `.docx` theo cùng quy ước, *khi* tải lên, *thì* kết quả giống dán nội dung chữ của file.
2. *Cho* file Excel theo mẫu với cả 4 loại câu, *khi* tải lên, *thì* tách đúng mọi câu; lỗi báo theo số hàng.
3. *Cho* G4, *khi* bấm tải file mẫu, *thì* nhận file `.xlsx` có sheet "Hướng dẫn" và ví dụ cho 4 loại.
4. *Cho* file không đúng định dạng hoặc quá lớn, *khi* tải lên, *thì* bị từ chối với lời giải thích.

#### US-45 · Nhập đề và tạo đề từ bản nháp (8)
1. *Cho* nội dung vừa dán hoặc tải lên, *khi* xử lý xong, *thì* lưu `BAN_NHAP` và mở ngay bản xem trước chia đôi: bên trái văn bản gốc có số dòng (dòng lỗi tô đỏ nhạt), bên phải mỗi câu một thẻ sửa được.
2. *Cho* bản nháp còn lỗi, *khi* xem nút Tạo đề, *thì* nút bị khóa; hết lỗi thì bật.
3. *Cho* bản nháp hết lỗi, *khi* bấm Tạo đề, *thì* tạo `CAU_HOI` (nguồn `nhap_file`) và `DE_THI`, bản nháp thành `da_tao_de`, có gợi ý "Lên lịch ca thi".
4. *Cho* bất kỳ nguồn nào (kể cả AI), *khi* chưa có người dạy bấm Tạo đề, *thì* không có đề hay câu hỏi nào được tạo.

#### US-46 · Adapter AI (8)
1. *Cho* `AI_PROVIDER=mock`, *khi* yêu cầu sinh bộ đề, *thì* nhận bộ đề mẫu cố định đúng schema, không gọi mạng.
2. *Cho* nhà cung cấp trả đầu ra sai schema, *khi* xử lý, *thì* thử lại tối đa 1 lần rồi báo lỗi; không lưu gì.
3. *Cho* nhà chính trả 429, 5xx hoặc quá thời gian, *khi* có nhà dự phòng, *thì* chuyển sang nhà dự phòng.
4. *Cho* người dạy đã dùng hết `AI_DAILY_LIMIT_PER_TEACHER` lượt trong ngày, *khi* gửi tiếp, *thì* bị từ chối với thông báo hạn mức.
5. *Cho* một yêu cầu gửi AI, *khi* kiểm tra nội dung, *thì* không có tên, mã hay bài làm của người học; khóa API không xuất hiện ở trình duyệt hay log.
6. *Cho* người học, *khi* gọi bất kỳ API AI nào, *thì* nhận 403.

#### US-47 · Trợ lý AI cho người dạy (8)
1. *Cho* người dạy ở G5, *khi* gửi câu hỏi, *thì* câu trả lời hiện dần (streaming).
2. *Cho* yêu cầu soạn bộ đề (chủ đề, số câu, loại câu, độ khó), *khi* AI trả về hợp lệ, *thì* bản nháp bộ đề bên phải cập nhật, mỗi câu một thẻ có "Tạo lại câu này", "Xóa" và sửa tay.
3. *Cho* bản nháp AI, *khi* bấm Tạo đề, *thì* đi cùng luồng với US-45 (nguồn `ai`).
4. *Cho* G5, *khi* mở, *thì* thấy "Đã dùng x/50 lượt hôm nay" và ghi chú rằng nội dung gửi AI sẽ rời máy chủ.

#### US-48 · Nhờ AI chuẩn hóa văn bản lỗi (3)
1. *Cho* bản nháp có câu lỗi định dạng, *khi* bấm "Nhờ AI chuẩn hóa", *thì* AI trả về văn bản theo quy ước, hệ thống tách và kiểm tra lại, kết quả vẫn chỉ là bản nháp.
2. *Cho* chưa cấu hình AI thật, *khi* xem G4, *thì* nút vẫn dùng được với Mock hoặc bị ẩn có giải thích.

### Bản 7 – Hoàn thiện (13 điểm)

#### US-49 · Tổng quan của người dạy (2)
1. *Cho* người dạy mở G1, *khi* trang tải, *thì* thấy ca thi hôm nay, ca đang diễn ra (có nút Giám sát) và bản nháp chờ duyệt, lọc theo kì đang chọn.

#### US-50 · Kết quả, thống kê và xuất Excel (5)
1. *Cho* một ca thi, *khi* người dạy mở G9, *thì* thấy bảng điểm, tỷ lệ đúng từng câu và báo cáo vi phạm.
2. *Cho* bảng điểm, *khi* bấm xuất Excel, *thì* nhận file `.xlsx` có điểm, thang 10, giờ nộp, cách nộp, số vi phạm.
3. *Cho* trang Báo cáo, *khi* lọc năm học → kì → lớp, *thì* số liệu theo đúng phạm vi đã chọn.

#### US-51 · Trang hệ thống của quản trị (3)
1. *Cho* quản trị viên ở Q3, *khi* đổi ngưỡng giám sát mặc định hoặc nhà cung cấp AI, hạn mức, *thì* giá trị mới có hiệu lực cho ca thi tạo sau và thay đổi ghi `NHAT_KY`.
2. *Cho* nhật ký, *khi* lọc theo người, hành động, thời gian, *thì* chỉ còn dòng khớp.

#### US-52 · Rà soát, tải, bảo mật và triển khai (3)
1. *Cho* mọi màn hình ở HD mục 10.4, *khi* kiểm tra, *thì* có đủ 4 trạng thái (đang tải, trống, lỗi, mất mạng), dùng được ở 360 px, axe không còn lỗi nghiêm trọng.
2. *Cho* 100 người dùng ảo (k6), *khi* cùng thi, tự lưu 10 giây và gửi vi phạm, *thì* không lỗi, chấm < 5 giây, cảnh báo tới người dạy < 2 giây.
3. *Cho* máy mới có Docker, *khi* chạy `docker compose up`, *thì* toàn bộ hệ thống chạy với dữ liệu mẫu; bản production có Caddy (HTTPS), `deploy.sh`, `backup.sh`.
4. *Cho* checklist OWASP Top 10, *khi* rà soát, *thì* không đọc được dữ liệu ngoài quyền.

## 4. Yêu cầu phi chức năng

| Nhóm | Yêu cầu đo được | Cách kiểm chứng |
|---|---|---|
| Hiệu năng | Trang làm bài tải dưới 2 giây; có kết quả chấm trong 5 giây sau khi nộp | Lighthouse/DevTools, log thời gian API |
| Tải đồng thời | 100 người thi cùng lúc không gián đoạn | k6 với 100 người dùng ảo |
| Độ tin cậy | Tự lưu mỗi 10 giây; mất mạng vẫn giữ bài, có mạng lại thì đồng bộ | Ngắt mạng giữa giờ thi rồi bật lại, đối chiếu đáp án |
| Thời gian thực | Cảnh báo tới người dạy dưới 2 giây | Ghi thời điểm phát hiện và hiển thị theo giờ máy chủ |
| AI camera | Báo động giả dưới 10%; bỏ sót dưới 20% (đề xuất) | Bộ video thử có gán nhãn |
| Trợ lý AI | Trò chuyện hiện dần; mọi bộ đề được lưu đều đúng schema; nhà chính hết hạn mức thì chuyển dự phòng | Test schema; giả lập lỗi 429 |
| Hẹn giờ | Ca thi đổi trạng thái đúng mốc giờ máy chủ; thông báo và tự nộp chậm không quá 1 phút | Test với đồng hồ giả; ca thi thử |
| Nhập đề | Tách đúng mọi câu của file mẫu; lỗi báo đúng câu và số dòng | Bộ file mẫu Word, Excel, văn bản dán (có cả file sai) |
| Tương thích | Chrome, Edge trên máy tính; Safari trên iPhone, Chrome trên Android; từ 360 px | Thiết bị thật và giả lập điện thoại của Playwright |
| Bảo mật | Mật khẩu băm; phân quyền theo vai trò và sở hữu; HTTPS; OAuth dùng state và PKCE; giới hạn tần suất; khóa API không lộ ra trình duyệt hay log | Gọi API trái quyền; checklist OWASP Top 10 |
| Quyền riêng tư | Đồng ý trước khi thi (cả phụ huynh với dưới 16 tuổi); chỉ lưu ảnh khi có vi phạm; ảnh xóa khi hết kì | Kiểm tra màn hình đồng ý và kho ảnh sau ca thi thử |
| Khả dụng | Tiếng Việt; nút trên điện thoại cao ≥ 44 px; đạt kiểm tra truy cập cơ bản (axe) | Playwright + axe; phiếu góp ý khi kiểm thử chấp nhận |

## 5. Ràng buộc đã chốt

15 quyết định ở HD mục 2 là ràng buộc cho mọi user story. Tóm tắt các điểm hay bị vi phạm khi cài đặt:

- Chỉ 4 loại câu. Lần 1 nhắc nhở, lần 2 cảnh báo, lần 3 báo đỏ (một hộp viền đỏ, không đổi cả màn hình), lần 4 mới dừng và **nộp phần đã làm**. Chỉ máy chủ đếm vi phạm.
- Không chặn chụp màn hình, không watermark, không chặn sao chép hay in.
- AI chỉ cho người dạy; trang thi không gọi dịch vụ AI.
- Mọi đề nhập hay do AI tạo là bản nháp cho tới khi người dạy bấm "Tạo đề".
- Đáp án đúng chỉ hiện sau khi ca thi kết thúc. Trạng thái ca thi suy ra từ giờ máy chủ.
- Học sinh dưới 16 tuổi: chưa có đồng ý của phụ huynh thì camera tắt.
- Người học xem được ảnh bằng chứng của chính mình; ngoài ra chỉ người dạy của lớp.
- Giao diện xanh dương và trắng, màu chính `#2563EB`, logo Quizz AI, chữ Be Vietnam Pro, mỗi trang một câu hỏi.

## 6. Kiểm tra yêu cầu theo 5 tiêu chí

| Tiêu chí | Cách đã kiểm tra | Kết quả |
|---|---|---|
| Hợp lệ (đúng nhu cầu) | Mỗi user story truy được về một mục của HD và một mục tiêu ở HD mục 1 | Đạt; bảng truy vết ở mục 7 |
| Nhất quán | Đối chiếu các story với 15 quyết định HD mục 2 và giữa các story với nhau | Có 2 điểm HD tự mâu thuẫn, đã chọn cách xử lý và ghi ở mục 8 |
| Đầy đủ | Mỗi màn hình HD mục 10.4, mỗi nhóm API HD mục 9 và mỗi kịch bản E2E HD mục 12.1 đều thuộc ít nhất một story | Đạt |
| Khả thi | Công nghệ ở HD mục 3 đáp ứng được; dịch vụ ngoài đều có bản giả | Đạt; rủi ro ghi ở `docs/risks.md` |
| Kiểm chứng được | Mỗi tiêu chí Cho – Khi – Thì chuyển thành test đơn vị, API hoặc E2E; yêu cầu phi chức năng có số đo | Đạt, trừ chỉ tiêu AI camera cần bộ video do người dùng quay |

## 7. Truy vết

| User story | Mục HD | Màn hình | Kịch bản E2E (HD 12.1) |
|---|---|---|---|
| US-01 – US-04 | 3, 6, 9, 10, 15 (Bản 0) | mọi đường dẫn (trang giữ chỗ) | `e2e/tests/smoke.spec.ts` |
| US-05 – US-11 | 8.1, 13 | C1, C2, Q1 | 1 |
| US-12 – US-15 | 4, 8.2 | Q2, G2, H2 | 2 |
| US-16 – US-20 | 7, 8.3 | G3, G6 | (test đơn vị) |
| US-21 – US-24 | 8.4, 8.5, 8.13 | G7 | 3, 4, 8, 9 |
| US-25 – US-30 | 8.6, 10.5, 10.6 | H1, H3, H4, H5 | 4, 5, 9, 10, 13 |
| US-31 – US-33 | 8.7, 8.8, 10.7 | H4 | 6 |
| US-34 – US-37 | 8.8, 8.13, 10.8 | G8 | 6, 7 |
| US-38 – US-42 | 8.9, 8.10 | H3, H4, H5, C2, `/dong-y/:token` | 11, 12 |
| US-43 – US-45 | 8.11, 10.9 | G4 | 3 |
| US-46 – US-48 | 8.12, 10.9 | G5, G4 | 14 |
| US-49 – US-52 | 8.14, 11, 14 | G1, G9, Q3 | toàn bộ |

## 8. Thay đổi và điểm cần làm rõ

| Ngày | Nội dung |
|---|---|
| 16/11/2026 | Bản đầu, sinh từ `HUONG_DAN_XAY_DUNG.md` |
| 16/11/2026 | HD mục 2 ghi mô hình Groq mặc định là `openai/gpt-oss-120b`, HD mục 13 ghi `openai/gpt-oss-20b`. Theo mục 2 (đã chốt): `GROQ_MODEL=openai/gpt-oss-120b`; OpenRouter (dự phòng) giữ `openai/gpt-oss-20b`. Cần người dùng xác nhận |
| 16/11/2026 | HD mục 6.1 đặt `mat_khau_hash` ở `NGUOI_DUNG`, nhưng Better Auth lưu mật khẩu băm ở bảng tài khoản liên kết. Cột `mat_khau_hash` nằm ở `TAI_KHOAN_LIEN_KET` (ADR 0003) |
| 27/11/2026 | Bản 1: đăng ký lại trên tài khoản chưa xác minh thì thay mật khẩu và họ tên (chống chiếm trước email); quản trị viên là chủ `ADMIN_EMAIL` đã xác minh; email của tenant Microsoft của trường coi là đã xác minh; mọi `/api/auth/*` qua một cổng để đếm lần sai và dịch lỗi (ADR 0006) |
| 27/11/2026 | US-06: tài khoản đăng ký bằng số điện thoại lưu `email` rỗng; thêm endpoint `POST /api/phone/sign-up` ngoài `/api/auth/*` (xem `docs/design.md` mục 9.1) |
| 27/11/2026 | Mô hình Groq mặc định chốt `openai/gpt-oss-120b` (người dùng xác nhận); OpenRouter dự phòng giữ `openai/gpt-oss-20b` |
| 27/11/2026 | US-08: ngoài giới hạn lần sai, mỗi địa chỉ hoặc số điện thoại chỉ được gửi tối đa 5 mã trong 15 phút |
| 27/11/2026 | US-07 tiêu chí 5: trường phổ thông ẩn nút Microsoft, chưa có công tắc bật lại. Đăng nhập Google, Microsoft mới kiểm thử với máy chủ nhà cung cấp giả lập, chưa thử với khóa thật |
| 27/11/2026 | Chốt mức xem lại mặc định là chỉ điểm; người dạy đặt K (giờ hoặc ngày) sau khi ca kết thúc để người học xem được bài làm và đáp án đúng (US-22, US-30). K mặc định 1 ngày (đã xác nhận). Cần thêm một trường ở bảng ca thi khi làm Bản 3 |
| 27/11/2026 | Chốt tính cả 10 loại vi phạm nếu thực hiện được và khả thi (US-22, US-32). Loại 06 (mất mạng) vẫn chỉ ghi nhận vì US-28 yêu cầu mất mạng không bị tính vi phạm; loại không phát hiện được trên thiết bị thì bỏ qua. Mặc định tính thêm 01, 03, 08 làm tăng nguy cơ dừng oan (rủi ro 1) |
| 27/11/2026 | US-12 (người dùng xác nhận): kì học phải nằm trong khoảng ngày của năm học; sửa ngày năm học làm một kì nằm ra ngoài thì bị từ chối. Kì `da_ket_thuc` không đổi lại thành `dang_hoc` được (một chiều, khớp HD mục 8.2 và 8.10); vẫn sửa được tên và ngày |
| 28/11/2026 | US-16: nối cặp là một-một (mỗi mục trái nối đúng một mục phải, không mục phải nào được nối hai lần; cột phải được có thêm mục gây nhiễu). Câu điền chỗ trống: mỗi thẻ chỉ dùng cho một chỗ trống, vì kéo thẻ ra thì thẻ rời khỏi kho; được có thẻ thừa làm nhiễu. Điểm mỗi câu tối đa 2 chữ số thập phân (vì chấm làm tròn 2 chữ số); tối đa 20 lựa chọn, thẻ hoặc cặp. Quy tắc mục 7.2 nằm ngay trong schema Zod `questionDraftSchema` (mỗi loại câu một lớp quy tắc), nên soạn tay, nhập đề và AI dùng chung một bộ quy tắc |
| 28/11/2026 | US-17: ngân hàng của một môn dùng chung cho mọi người dạy (xem được hết); chỉ người tạo hoặc quản trị viên sửa, xóa được. Câu đã nằm trong một đề thì không sửa được (tránh làm đổi bài đã làm), chỉ xóa mềm được; muốn đổi thì thêm câu mới. Tìm theo nội dung không phân biệt chữ hoa, chữ thường và dấu (cột `de_bai`, collation `utf8mb4_unicode_ci`) |
| 28/11/2026 | US-18: chấm theo phần trăm điểm (nhân trước, chia sau, làm tròn một lần), nên tổng điểm bài đúng bằng tổng điểm các câu. Câu nhiều đáp án: mã lựa chọn không có trong câu tính là chọn sai; chọn trùng một lựa chọn chỉ tính một lần. Câu sắp xếp chấm theo từng vị trí (thẻ đúng chỗ). Câu trả lời sai dạng (không đọc được) được 0 điểm |
| 28/11/2026 | US-19: `hoan_vi` lưu cả seed lẫn thứ tự đã sinh (câu và từng danh sách lựa chọn), nên đổi thuật toán sau này không làm lệch bài cũ. Nối cặp xáo cả hai cột; lựa chọn `locked` đứng yên. Tiêu chí 3 (tạo `BAI_THI`) dùng `PermutationBuilder` khi làm chức năng vào thi ở Bản 3 |
| 28/11/2026 | US-30: có K thì trước mốc kết thúc + K chỉ thấy điểm (chế độ `khong` thì không thấy gì), từ mốc đó thấy bài làm và đáp án đúng. Không có K thì theo chế độ của ca, đáp án đúng chỉ hiện khi ca đã kết thúc (hoặc bị hủy). K tính từ mốc kết thúc theo kế hoạch: giờ đóng + thời lượng (hoặc giờ đóng nếu cắt theo giờ đóng) + số phút cộng thêm lớn nhất. Bài bị dừng xem như bài đã nộp. Danh sách kết quả chỉ hiện điểm khi mức xem lại cho phép. Bài của người học vẫn xem được dù đã rời lớp |
| 28/11/2026 | US-23: vòng lặp nền chạy trong tiến trình API mỗi 30 giây (ADR 0010). Thông báo giao ca gửi trong web và email cho mọi thành viên lớp lúc đó (kể cả dòng chờ kích hoạt có email); ca đã hủy hoặc đã đóng thì không báo. Ca mở trong vòng 15 phút kể từ lúc giao thì chỉ nhận một thông báo (đã có giờ mở), không nhắc thêm. Đổi giờ mở thì được nhắc lại. Tự nộp bài `dang_lam` quá hạn 60 giây với `cach_nop = may_chu`. Xóa ảnh vi phạm hằng ngày làm ở Bản 5 |
| 28/11/2026 | US-29: các câu chưa gửi đi kèm lệnh nộp; chấm ngay trong cùng giao dịch. Nộp sau phút ân hạn vẫn được nhận nhưng chỉ tính các câu đã lưu kịp. Câu chưa làm được 0 điểm và không có dòng `TRA_LOI`. Hết giờ thì trang khóa phần làm bài, tự nộp `het_gio` và thử lại tới khi được; máy chủ báo bài đã nộp (thẻ khác, hoặc vòng lặp nền) thì coi như xong. "Còn 5 phút" chỉ hiện khi đồng hồ vượt mốc lúc trang đang mở |
| 28/11/2026 | US-28: mỗi đáp án ghi ngay vào `localStorage` rồi gửi theo gói (10 giây, khi đổi câu, khi có mạng lại, và một lần `keepalive` khi rời trang); một lần gửi treo quá 8 giây coi như mất mạng. Máy chủ giữ bản có `luu_luc` mới nhất, coi thời điểm ở tương lai là bây giờ, và không nhận đáp án đánh dấu sau hạn nộp (60 giây ân hạn chỉ bù độ trễ mạng). Cờ "xem lại" của câu chưa trả lời chỉ giữ trên trang cho tới khi có đáp án. Bài kết thúc thì xóa bản lưu trên máy. Giới hạn: hai thẻ cùng một bài ghi đè bản lưu trên máy của nhau (máy chủ vẫn giữ bản mới nhất) |
| 28/11/2026 | US-27: bố cục H4 theo thiết bị máy chủ đã xác định (`thiet_bi`), không theo bề rộng cửa sổ. Câu sắp xếp dùng nút lên, xuống trên cả hai thiết bị (thay cho kéo bằng dnd-kit ở HD 10.5); điền chỗ trống kéo thả bằng HTML5 trên máy tính, chạm thẻ rồi chạm chỗ trống trên mọi thiết bị; không có thao tác nào chỉ làm được bằng chuột. Thứ tự thẻ ban đầu chưa tính là đã trả lời: người học sắp xếp hoặc bấm "Giữ thứ tự này". Đồng hồ tính theo giờ máy chủ cộng đồng hồ đơn điệu (`performance.now`), nên đổi giờ máy giữa bài cũng không đổi thời gian còn lại. Màu chip "Cảnh báo x/3" theo mức làm ở US-32. Chế độ sáng, tối được nhớ trên máy |
| 28/11/2026 | US-26: máy chủ xác định thiết bị từ User-Agent (điện thoại, máy tính bảng là `dien_thoai`), người học không tự chọn. Ca chưa tới giờ giao thì người học nhận 404; không thuộc lớp thì 403. Bấm Vào thi hai lần cùng lúc chỉ tạo một bài (khóa dòng `ca_thi`); đã có bài `dang_lam` thì trả lại bài đó. Chưa kiểm tra đồng ý giám sát (mục 8.10): làm ở Bản 5. Giới hạn: iPad từ iPadOS 13 gửi User-Agent như máy Mac nên được coi là máy tính. Bài làm vẫn mở được cho chính người học dù đã bị xóa khỏi lớp. Thẻ của câu sắp xếp luôn được xáo, kể cả khi ca tắt xáo trộn đáp án, vì thứ tự soạn thường chính là đáp án |
| 28/11/2026 | US-24: socket xác thực bằng cookie phiên lúc bắt tay, chỉ nhận trang cùng `APP_URL`; mỗi socket vào phòng của người dùng và của phiên đăng nhập, đăng xuất thì đóng các socket của phiên đó. Thông báo lưu trước rồi mới đẩy và gửi thư; gửi thư lỗi thì vẫn giữ thông báo. Liên kết trong thông báo chỉ là đường dẫn nội bộ. Chuông hiện 30 thông báo mới nhất |
| 28/11/2026 | US-25: H1 mặc định lọc theo kì đang học, có lựa chọn "Mọi kì". Ca đã hủy vẫn hiện ở nhóm "Đã qua" với chữ "Ca thi đã bị hủy", không có nút. Nút Vào thi chỉ có khi ca đang mở và còn lượt làm |
| 28/11/2026 | US-22: `CA_THI.cau_hinh` lưu khóa tiếng Anh (`shuffleQuestions`, `shuffleOptions`, `review`, `reviewAfter` {`amount`, `unit` giờ/ngày}, `devices`, `proctoring` {`enabled`, `camera`, `countedTypes`, `fullscreen`}) thay cho tên tiếng Việt ở HD mục 8.4, cùng quy ước với nội dung câu hỏi. Ca thi thuộc người dạy của lớp (quản trị viên xem được mọi ca); chỉ giao được đề của chính mình, đã "sẵn sàng" và cùng môn với lớp; không giao vào kì đã kết thúc; giờ đóng đã qua thì bị từ chối. Sau giờ mở chỉ được lùi giờ đóng (mọi thứ khác giữ nguyên), muốn đổi khác thì hủy ca và lên lịch ca mới. Ca đã hủy hoặc đã kết thúc thì không sửa, không hủy được. Giờ trên giao diện là giờ Việt Nam (`Asia/Ho_Chi_Minh`), chưa đọc `mui_gio` của trường |
| 28/11/2026 | US-21: `getSessionState(caThi, now, baiDangLam)` nhận thêm số bài còn `dang_lam` và số phút cộng thêm lớn nhất, vì tiêu chí 5 và mốc kết thúc cần chúng. Đúng giờ đóng là đã hết vào thi (mở ≤ now < đóng). Giờ gửi lên phải có múi giờ (ISO có `Z` hoặc `+07:00`); bỏ trống giờ giao là giao ngay. Thời lượng tối đa 24 giờ. Ca đã kết thúc thì không hủy được (để mốc công bố đáp án không mất) |
| 28/11/2026 | US-20: đề thuộc người tạo (quản trị viên xem được mọi đề; người dạy khác nhận 403). "Đề đã có ca thi bắt đầu" là có ca thi đã tới giờ mở và không bị hủy trước giờ mở. Đề đã khóa vẫn sửa được tên, mô tả, trạng thái; chỉ câu và điểm là không đổi. Rút ngẫu nhiên trả về các câu rút được để người dạy xem rồi lưu cùng danh sách, không tự lưu vào đề; không rút trùng câu đã có. Câu đã rời ngân hàng vẫn ở lại đề cũ nhưng không thêm mới được. Đề chỉ chuyển sang "sẵn sàng" khi có ít nhất một câu. Bản sao mang tên "(bản sao)", ở trạng thái nháp, thuộc người nhân bản |
| 29/11/2026 | US-30: điểm từng câu chỉ hiện khi cả ca thi kết thúc (người nộp sớm vẫn thấy tổng điểm và bài làm theo chế độ xem lại, nhưng không thấy câu nào đúng sai), để mọi người cùng biết kết quả một lúc |
| 29/11/2026 | US-22: hủy ca thi khi còn bài đang làm thì máy chủ tự nộp phần đã lưu (`cach_nop = may_chu`) và chấm, không bỏ bài |
| 29/11/2026 | US-32: bỏ hẳn loại vi phạm 06 (mất mạng): không tính và không ghi nhận thành vi phạm; các loại còn lại giữ số cũ (01 đến 05, 07 đến 10) |
| 30/11/2026 | US-38: camera `bat_buoc_may_tinh` là bắt buộc trên máy tính, tùy chọn trên điện thoại; `tuy_chon` thì người học tự bật ở H3. Camera bắt buộc mà chưa cho hình thì nút Vào thi tắt; camera có hình nhưng trình duyệt không chạy được AI thì vẫn được vào thi. Mỗi hành vi 01, 02, 03 báo một lần rồi chỉ báo lại sau khi điều kiện dứt; hai khung hình cách nhau quá 2 giây (trang ẩn, máy bận) thì tính lại từ đầu. Góc quay đúng 35° chưa tính (ADR 0013) |
| 30/11/2026 | US-39: camera đang bật thì mọi sự kiện giám sát (cả sự kiện trình duyệt) đều chụp một ảnh lúc đó; mỗi vi phạm giữ ảnh đầu tiên, nhận trong 2 phút sau vi phạm (kể cả khi bài vừa bị dừng). Người dạy của lớp và quản trị viên xem được ảnh; đường dẫn có chữ ký là quyền xem trong 10 phút, không cần đăng nhập để thẻ `<img>` tải được (ADR 0014) |
| 30/11/2026 | US-40: ca thi có giám sát mới cần đồng ý; máy chủ từ chối vào thi (409 `CONSENT_REQUIRED`) khi người học chưa đồng ý với phiên bản nội dung hiện tại. Rút lại đồng ý không chặn việc thi: từ ca sau camera tắt, không có ảnh bằng chứng, trình duyệt vẫn được giám sát; người học đồng ý lại được ở C2. `BAI_THI.dong_y_luc` là thời điểm của đồng ý cho phép camera lúc vào thi, rỗng thì bài đó không dùng camera. Quản trị viên cũng được nêu là người xem được dữ liệu (ADR 0015) |
| 30/11/2026 | US-41: tuổi tính theo ngày ở múi giờ của trường lúc vào thi; không có ngày sinh thì coi là đủ tuổi (trường đại học không hỏi), trường phổ thông thì bắt nhập trước (409 `BIRTH_DATE_REQUIRED`). Học sinh phải tự đồng ý trước khi gửi thư cho phụ huynh; gửi lại thư thì liên kết cũ hết dùng được, tối đa một thư mỗi phút. Quan hệ chọn trong Bố, Mẹ, Người giám hộ. Rút lại đồng ý của học sinh không xóa đồng ý của phụ huynh. G8 hiện "Camera tắt" theo `camera_bat` mà trang thi báo qua tín hiệu sống. Chỉ ca thi có giám sát mới đòi ngày sinh (tuổi chỉ ảnh hưởng tới camera). Không nhận email phụ huynh trùng email của học sinh; phụ huynh đã đồng ý thì không gửi thư mới (ADR 0016) |
| 30/11/2026 | US-42: việc xóa ảnh chạy trong vòng lặp nền, lần đầu khi máy chủ khởi động rồi mỗi ngày một lần theo giờ Việt Nam (`OncePerDay`, chưa đọc `mui_gio`); xóa file trước, rồi xóa `anh_chup`, theo lô 200; ảnh lỗi được ghi log và thử lại hôm sau. `eval:camera` chạy đúng mô hình và quy tắc của trang thi trên từng khung hình video (5 hoặc 2 khung mỗi giây video), nên kết quả không phụ thuộc máy nhanh hay chậm. Một lần báo là đúng nếu cùng loại và rơi vào khoảng có nhãn, hoặc chậm tối đa 2 giây sau khoảng đó. Video không được commit (`eval/camera/README.md`) |
