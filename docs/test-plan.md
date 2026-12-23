# Kế hoạch kiểm thử

Nguồn: `HUONG_DAN_XAY_DUNG.md` (viết tắt **HD**) mục 11, 12 và 18. Kết quả từng lần chạy ghi ở `docs/test-report.md`.

## 1. Chiến lược

- **Test trước (TDD)** cho phần logic: chấm điểm, xáo trộn, máy trạng thái vi phạm, lịch ca thi, bộ đọc đề, kiểm tra JSON. Viết test từ tiêu chí Cho – Khi – Thì trong `docs/srs.md`, chạy để thấy thất bại, rồi mới cài đặt.
- **Tháp kiểm thử:** nhiều test đơn vị cho hàm thuần → test tích hợp API với MySQL thật → ít kịch bản đầu cuối bằng trình duyệt cho các luồng chính.
- **Thời gian là dữ liệu vào:** mọi service lấy giờ qua `Clock`; test dùng `FakeClock`, không chờ thời gian thật.
- **Dịch vụ ngoài luôn có bản giả** (OTP ghi ra log, AI Mock, Mailpit hoặc ghi thư ra log) nên toàn bộ kiểm thử chạy không cần khóa thật.
- **Cuối mỗi bản:** chạy toàn bộ test đơn vị, API và E2E của bản đó, sửa hết lỗi rồi mới gắn tag.

## 2. Loại kiểm thử

| Loại | Phạm vi | Công cụ | Khi nào | Tiêu chí đạt |
|---|---|---|---|---|
| Đơn vị | Chấm 4 loại câu; xáo trộn có khóa vị trí; máy trạng thái vi phạm 4 bước; gộp sự kiện 3 giây; trạng thái ca thi theo giờ; tính hạn nộp (vào muộn đủ giờ/cắt theo giờ đóng); bộ đọc đề (dán, Word, Excel); kiểm tra JSON câu hỏi; tính tuổi và điều kiện đồng ý | Vitest, đồng hồ giả | Mỗi việc, viết trước khi cài đặt | Mọi test qua; logic chính phủ ≥ 80% dòng lệnh |
| Tích hợp API | Đăng nhập; vào thi; tự lưu; nộp; chấm; gọi trái quyền; vào thi ngoài giờ mở; người học xem ảnh của người khác (phải bị từ chối) | Supertest + MySQL test | Mỗi việc có API | Luồng đúng; lệnh trái quyền/trái giờ bị từ chối |
| Đầu cuối | Mục 3 dưới đây | Playwright (Desktop Chrome, iPhone 13, Pixel 7) | Cuối mỗi bản | Các kịch bản chính đều qua |
| Thiết bị thật | iPhone (Safari), Android (Chrome): rời ứng dụng, cuộc gọi đến, kéo thả cảm ứng, thông báo đẩy | Checklist thủ công ở mục 6 | Cuối bản 3, 4 và 7 | Không mất bài; vi phạm ghi đúng loại |
| Đăng nhập | Google, Microsoft, email, số điện thoại | Thủ công (khi có khóa) + test API với OTP giả | Cuối bản 1 | Cả 4 cách vào được (2 cách OAuth kiểm thử khi có khóa) |
| Nhập đề | Bộ file mẫu trong `server/test/fixtures/` (đúng và sai) | Vitest | Bản 6 | Tách đúng; file lỗi báo đúng câu và dòng |
| Trợ lý AI | Đúng schema; đầu ra lỗi bị chặn; 429 thì chuyển dự phòng | Vitest với nhà cung cấp giả | Bản 6 | Mọi bộ đề lưu đều hợp lệ |
| Tải | 100 người cùng thi, tự lưu 10 giây, gửi vi phạm | k6 (`load/exam.k6.js`) | Bản 7 | Không lỗi; chấm < 5 giây; cảnh báo < 2 giây |
| AI camera | Hành vi 01–03 trên bộ video thử | Video tự quay có gán nhãn; công cụ `npm run eval:camera` | Bản 5 | Báo động giả < 10% |
| Bảo mật cơ bản | Phân quyền, token, khóa API | Test API + checklist OWASP | Bản 7 | Không đọc được dữ liệu ngoài quyền |
| Chấp nhận | Ca thi thử 15 phút với ~10 người trên máy tính và điện thoại | Phiếu góp ý | Trước khi bảo vệ (người dùng làm) | Use case chính chạy đúng |

## 3. Kịch bản E2E bắt buộc (HD mục 12.1)

| # | Kịch bản | Bản | Trạng thái |
|---|---|---|---|
| 1 | Quản trị viên đăng nhập, cấp quyền người dạy cho một tài khoản | 1 | ☑ |
| 2 | Người dạy tạo lớp trong kì hiện tại, nhập danh sách bằng Excel, sinh mã tham gia; người học vào lớp bằng mã | 2 | ☑ |
| 3 | Người dạy dán đề có đáp án (có 1 câu sai định dạng) → thấy lỗi đúng dòng → sửa → Tạo đề → lên lịch ca thi giao sau 1 phút | 6 | ☑ |
| 4 | Tới giờ giao, ca thi hiện trong Lịch thi của người học; tới giờ mở, nút Vào thi bật | 3 | ☑ |
| 5 | Người học làm hết đề trên **giả lập iPhone**: đủ 4 loại câu (kéo thả bằng chạm chọn rồi chạm đặt), nộp qua bảng câu hỏi, thấy kết quả theo chế độ xem lại | 3 | ☑ |
| 6 | Người học trên máy tính rời trang 4 lần (cách nhau > 3 giây): thấy lần lượt thông báo nổi, hộp vàng, hộp đỏ, trang dừng bài; người dạy thấy đúng 4 mức trên G8 trong < 2 giây; bài đã nộp phần đã làm | 4 | ☑ |
| 7 | Người dạy gỡ một vi phạm → bộ đếm người học giảm; mở lại bài bị dừng + cộng 5 phút → người học làm tiếp, vi phạm tiếp theo lại dừng bài | 4 | ☑ |
| 8 | Vào thi muộn với `vao_muon_du_gio = true` → đủ thời lượng; với `false` → hạn nộp cắt theo giờ đóng | 3 | ☑ |
| 9 | Hết giờ không bấm nộp → tự nộp (trình duyệt); đóng trình duyệt giữa chừng → máy chủ tự nộp sau hạn + 60 giây | 3 | ☑ |
| 10 | Mất mạng 30 giây giữa bài → không mất đáp án, không tính vi phạm | 3 | ☑ |
| 11 | Học sinh phổ thông dưới 16 tuổi: chưa có đồng ý phụ huynh → camera tắt, vẫn làm bài; phụ huynh xác nhận qua email (Mailpit) → ca sau camera bật | 5 | ☑ |
| 12 | Người học xem được ảnh bằng chứng của mình; gọi API ảnh của người khác bị từ chối | 5 | ☑ |
| 13 | Đáp án đúng chưa hiện khi ca thi chưa kết thúc; hiện sau khi kết thúc (nếu chế độ xem lại cho phép) | 3 | ☑ |
| 14 | Trợ lý AI (MockProvider) sinh bộ đề nháp → Tạo đề | 6 | ☑ |

Ngoài 14 kịch bản trên, `e2e/tests/smoke.spec.ts` (Bản 0) kiểm tra nền tảng: trang chủ nối được tới máy chủ và CSDL, token màu và chữ, điều hướng theo thiết bị, chế độ thi không có điều hướng, rộng 360 px không tràn, axe không có lỗi nghiêm trọng.

## 4. Môi trường và cách chạy

| Việc | Lệnh | Cần có |
|---|---|---|
| Kiểm tra trước khi commit | `npm run lint && npm run typecheck && npm test` | MySQL đang chạy |
| Một file test | `npx vitest run <đường dẫn>` | MySQL nếu là test API |
| Độ phủ | `npm run test:coverage` | MySQL |
| Đầu cuối | `npm run test:e2e` | MySQL; Playwright tự bật server và client |

- **CSDL test:** test API dùng CSDL riêng `thi_trac_nghiem_test` (biến `TEST_DATABASE_URL`). `server/test/global-setup.ts` tự tạo và áp migration trước khi chạy; `resetDatabase()` làm trống bảng trước mỗi test. Mã test từ chối chạy nếu tên CSDL không kết thúc bằng `_test`.
- **Test API chạy tuần tự** theo file (dùng chung một CSDL); test đơn vị không đụng CSDL.
- **Đồng hồ:** `createTestContext()` trong `server/test/context.ts` nối service thật với `FakeClock` đặt ở 10:00 ngày 16/11/2026 (giờ Việt Nam).
- **Thiết bị giả lập:** Desktop Chrome, iPhone 13, Pixel 7, ngôn ngữ `vi-VN`, múi giờ `Asia/Ho_Chi_Minh`.
- **WebKit:** bản WebKit của Playwright không ký số nên bị Windows Smart App Control chặn. Trên máy như vậy đặt `E2E_WEBKIT=off`: profile iPhone 13 chạy bằng Chromium với cùng kích thước màn hình, cảm ứng và user agent. CI (Linux) luôn chạy WebKit thật. Hành vi riêng của Safari phải kiểm trên iPhone thật (mục 6).
- **CI:** `.github/workflows/ci.yml` chạy lint, typecheck, test (dịch vụ MySQL 8.4), build cho mọi push và pull request; E2E chỉ trên nhánh `main`.

## 5. Dữ liệu kiểm thử

- Dữ liệu mẫu: `npm run seed` (đại học) và `npm run seed:pho-thong` (phổ thông, có học sinh dưới 16 tuổi). Tài khoản mẫu dùng mật khẩu chung `Demo@1234` (HD mục 6.3).
- File đề mẫu đúng và sai: `server/test/fixtures/` (Bản 6).
- Bộ video thử AI camera: do người dùng quay (khoảng 30 video 1–2 phút, người được quay ký đồng ý), kèm file JSON gán nhãn thời điểm.

## 6. Checklist thiết bị thật (thủ công)

Làm trên iPhone (Safari) và Android (Chrome) ở cuối Bản 3, 4 và 7. Ghi kết quả vào `docs/test-report.md`.

| # | Việc | Kỳ vọng | Bản |
|---|---|---|---|
| T1 | Làm hết một đề đủ 4 loại câu | Chạm vào đâu trên thẻ đáp án cũng chọn được; kéo thả bằng chạm chọn rồi chạm đặt; nối cặp bằng danh sách chọn | 3 |
| T2 | Nộp bài | Chỉ nộp được trong bảng câu hỏi; có hỏi lại một lần | 3 |
| T3 | Bật chế độ máy bay 30 giây rồi tắt | Hiện dải "Mất kết nối…"; không mất đáp án; không tính vi phạm | 3 |
| T4 | Khóa màn hình rồi mở lại | Đồng hồ vẫn đúng theo giờ máy chủ | 3 |
| T5 | Về màn hình chính rồi quay lại | Ghi một vi phạm loại 05; hiện lời nhắc 1/3 | 4 |
| T6 | Có cuộc gọi hoặc thông báo che trang | Ghi đúng một lần (gộp sự kiện 3 giây) | 4 |
| T7 | Rời ứng dụng 4 lần | Lần lượt nhắc nhở, cảnh báo, báo đỏ, dừng bài; bài nộp phần đã làm | 4 |
| T8 | Người dạy giám sát trên điện thoại | Danh sách một cột; ngăn chi tiết toàn màn hình; Gỡ, Cộng thêm phút, Mở lại bài dùng được | 4 |
| T9 | Thông báo đẩy trên Android | Nhận khi có báo đỏ dù không mở trang | 4 |
| T10 | Thông báo đẩy trên iPhone | Sau khi "Thêm vào màn hình chính" (iOS 16.4+) thì nhận được; chưa thêm thì có hướng dẫn | 4 |
| T11 | Xoay ngang màn hình khi làm bài | Bố cục không vỡ, không mất câu đang làm | 7 |
| T12 | Màn hình nhỏ 360 px | Không tràn ngang; vùng bấm cao ≥ 44 px | 7 |

## 7. Đánh giá AI camera (Bản 5)

- Báo động giả = FP / (TP + FP); bỏ sót = FN / (TP + FN). Chỉ tiêu: báo động giả < 10%, bỏ sót < 20%.
- Báo cáo theo từng điều kiện: đủ sáng, thiếu sáng, đeo kính, 2 người, quay mặt, cúi ghi chép.
- Công cụ: `npm run eval:camera` chạy trên thư mục video có nhãn.

## 8. Kiểm thử tải (Bản 7)

Từ gốc dự án trên Ubuntu, cài thư viện bằng `npm ci`, chuẩn bị Docker, Python 3 có Pillow và hai image cùng thẻ. Lệnh mặc định dùng `quizz-server:fresh-b5262bd` và `quizz-web:fresh-b5262bd`. Có thể chọn cặp image khác bằng biến `QUIZZ_LOAD_TAG`.

```bash
npm run test:load
```

Lệnh chạy lần lượt 30, 50 và 100 người học với một người dạy. Để thử một mức, ví dụ 50, dùng `npm run test:load -- 50`. Script tạo mạng Docker nội bộ, không công bố cổng hoặc gắn dữ liệu thật. MySQL được khởi tạo riêng, API chạy ở chế độ kiểm thử. Mỗi mức thử có ca mới và 40 câu mỗi bài. Các container cùng volume thử được xóa khi kết thúc.

Người dạy theo dõi G8 qua Socket.IO. Người học đồng loạt đăng nhập và bắt đầu sau cửa sổ đăng nhập 20 giây. Mỗi người gửi tín hiệu 10 giây một lần, một sự kiện chuyển tab, một ảnh JPEG nhiễu nhân tạo và 10 lượt tự lưu, mỗi lượt 4 câu. Cả nhóm nộp tại mốc 115 giây tính từ giờ bắt đầu chung, sau đó truy vấn điểm.

Chỉ tiêu US-52 và cách đối chiếu

- Không có yêu cầu HTTP hay kiểm tra nghiệp vụ thất bại. Đối chiếu độc lập số bài đã chấm, câu trả lời và vi phạm có đường dẫn ảnh trong MySQL.
- Thời gian nộp bài có chấm điểm, p95 dưới 5 giây. Độ trễ từ thời điểm máy chủ ghi nhận vi phạm đến lúc G8 nhận thông báo, p95 dưới 2 giây. Phải có đủ cảnh báo của tất cả học viên.
- Theo dõi riêng p95 API lấy đề dưới 2 giây. Để đánh giá thời gian tải toàn trang cần đo thêm trên trình duyệt.
- Tệp kết quả nằm ở `.tools/load/run.*/`. Mỗi mức tải có báo cáo k6, số liệu Docker và bốn số truy vấn MySQL theo thứ tự số bài, số bài đã chấm, số câu trả lời, số vi phạm có ảnh. Lệnh trả mã khác 0 khi không đạt ngưỡng hoặc lệch số liệu.

Đã làm để trang tải nhanh: tách mã theo trang (`React.lazy`), gói JavaScript ban đầu giảm từ 951 kB xuống 360 kB (112 kB gzip). Trang làm bài chỉ thêm 37 kB.

## 9. Checklist bảo mật (Bản 7)

Rà theo OWASP Top 10, mỗi mục có ít nhất một test API:

| Mục | Kiểm tra |
|---|---|
| Phân quyền | Người học gọi API của người dạy, quản trị → 403; người dạy A đọc lớp, ca thi, kết quả của người dạy B → 403; người học đọc bài, ảnh của người khác → 403 |
| Lộ đáp án | Không phản hồi nào cho người học chứa `dap_an` trước khi ca thi kết thúc |
| Xác thực | Mật khẩu băm; cookie httpOnly, SameSite=Lax, Secure khi HTTPS; giới hạn đăng nhập và OTP sai; OAuth có state và PKCE; Microsoft kiểm tra `tid` |
| Dữ liệu vào | Mọi đầu vào qua Zod; file tải lên kiểm tra loại và kích thước; không ghép chuỗi SQL |
| Bí mật | Khóa API chỉ đọc từ biến môi trường; không có trong log, phản hồi, gói JavaScript của trình duyệt |
| Ảnh bằng chứng | URL có chữ ký, hết hạn sau 10 phút; không đoán được đường dẫn file |
| Token | Token đồng ý của phụ huynh chỉ lưu dạng băm, hạn 7 ngày, dùng một lần |
| Thời gian | Chỉnh giờ trên máy người học không kéo dài được bài; trạng thái ca thi chỉ theo giờ máy chủ |
| Giám sát | Chặn JavaScript hay chặn socket bị ghi nhận qua mất tín hiệu; bộ đếm vi phạm chỉ ở máy chủ |

**Rà soát giao diện (01/12/2026, US-52, tiêu chí 1):**

- **Kiểm tra tự động bằng Playwright** (360 px không tràn ngang và axe không có lỗi mức serious/critical) đã phủ các màn hình sau:
  - trang chủ, C1 (đăng nhập, đăng ký), C2;
  - H1, H2, H4 (trang mẫu), H5 (danh sách);
  - G1, G2, G3, G4 (cả trang bản nháp), G5, G6 (cả trang soạn đề), danh sách ca thi, G7, G8 (360 px), G9 (báo cáo);
  - Q1, Q2, Q3;
  - trang "Không tìm thấy".
- **Bốn trạng thái** (đang tải, trống, lỗi có nút Thử lại, mất mạng) có test giao diện ở từng trang khi làm user story của trang đó. Các trang dùng chung `LoadError` và `ListSkeleton`; mất mạng hiện "Không kết nối được tới máy chủ".
- **Chưa có kiểm tra axe tự động** cho H3 (chuẩn bị vào thi), H5 (chi tiết bài), G8 (khi có người học thật) và G9 (kết quả một ca). Lý do là các trang này cần một ca thi đang chạy hoặc đã kết thúc. Các trang này đã được kiểm tra phần tử và nhãn bằng test giao diện, và sẽ được kiểm tra bằng tay ở checklist thiết bị thật (mục 6).

**Kết quả rà soát bảo mật (01/12/2026, US-52, tiêu chí 4):**

| Mục OWASP 2021 | Kết quả | Bằng chứng |
|---|---|---|
| A01 Kiểm soát truy cập | Đạt | 27 file test API có ca 403/404. Ví dụ: người dạy khác lớp không đọc được kết quả, file Excel hay báo cáo (`reports.routes.test.ts`); người học không đọc được bài, ảnh của người khác (`results`, `evidence`); `/api/admin/*` chỉ cho quản trị viên (`settings.routes.test.ts`) |
| A02 Lỗi mã hóa | Đạt | Mật khẩu băm scrypt (Better Auth); token phụ huynh chỉ lưu SHA-256; ảnh bằng chứng có chữ ký HMAC hết hạn 10 phút; production có HTTPS và HSTS qua Caddy |
| A03 Injection | Đạt | Mọi đầu vào qua Zod; truy vấn qua Prisma, chỉ có `$queryRaw` dạng template (tham số hóa), không có `$queryRawUnsafe`; tìm kiếm `LIKE` escape `%` và `_` |
| A04 Thiết kế không an toàn | Đạt | Bộ đếm vi phạm và trạng thái ca thi chỉ ở máy chủ, theo `Clock`; đáp án không gửi xuống trước khi ca kết thúc (`attempts.routes.test.ts`) |
| A05 Cấu hình sai | Đạt một phần | `helmet` ở API; CSP, HSTS, `frame-ancestors 'none'` ở Caddy (chưa chạy thử); seed từ chối chạy ở production; `/dev/dang-nhap-nhanh` chỉ có khi chạy dev |
| A06 Thành phần lỗi thời | Đạt một phần | `npm audit fix` ngày 01/12/2026 đã sửa `engine.io` (DoS) và `cross-spawn`. Còn hai mục cần nâng phiên bản lớn:<br>- `effect`: chỉ có trong Prisma CLI, dùng lúc migrate, không chạy khi phục vụ người dùng;<br>- `uuid`: qua exceljs; mã không gọi `uuid` với tham số `buf`.<br>Cần chạy `npm audit` trước mỗi lần triển khai |
| A07 Xác thực | Đạt | Khóa 15 phút sau 5 lần sai; OTP và mã email có giới hạn; OAuth có state và PKCE; Microsoft kiểm tra `tid`; IP sau proxy lấy theo `TRUST_PROXY` |
| A08 Toàn vẹn dữ liệu | Đạt | Lockfile cố định phiên bản; Docker build bằng `npm ci` |
| A09 Ghi log | Đạt | `NHAT_KY` ghi các thao tác ở HD 8.14, xem và lọc ở Q3; log máy chủ không ghi cookie, token, chữ ký ảnh hay khóa API |
| A10 SSRF | Đạt | Máy chủ chỉ gọi đến địa chỉ cố định trong biến môi trường (AI, SMTP); thông báo đẩy chỉ nhận endpoint của Google, Mozilla, Apple, Microsoft |

## 10. Tiêu chí kết thúc

**Mỗi user story:** đạt mọi tiêu chí chấp nhận; có test cho phần logic; test và lint qua; đã review mã; chạy được trên Chrome máy tính và giả lập điện thoại nếu có giao diện.

**Toàn dự án (HD mục 18):** `docker compose up` trên máy sạch chạy được với dữ liệu mẫu; lint, typecheck, test qua với độ phủ logic chính ≥ 80%; 14 kịch bản E2E qua trên Desktop Chrome và giả lập iPhone/Android; k6 100 người đạt chỉ tiêu; mọi màn hình đủ 4 trạng thái, dùng được ở 360 px, axe không còn lỗi nghiêm trọng; cả hai chế độ trường chạy đúng tên gọi và luồng đồng ý.

## Kiểm tra bổ sung cho bản 0.8

- Mở trang chủ ở 360 px và trên máy tính. Kiểm tra logo, tiêu đề, đăng nhập trực tiếp, điều hướng theo vai trò và đường dẫn cũ.
- Quản trị viên tạo lớp cho người dạy. Xác nhận xóa lớp, đề chưa dùng. Thử lưu trữ khi còn ca mở, sau khi hủy ca và sau khi có kết quả. Khôi phục và đối chiếu kết quả.
- Chuyển qua lại giữa hai thiết bị, hai tab và thử chuyển đồng thời. Kiểm tra quyền đọc đề, lưu đáp án, nộp bài, tín hiệu giám sát, ảnh và thời gian còn lại. Ngắt mạng thiết bị cũ, kết nối lại và kiểm tra nó không lấy lại quyền.
- Trên Android thật, thử cả cửa sổ nổi và chia màn hình của từng hãng. Ghi lại phiên bản trình duyệt, kích thước màn hình, cửa sổ và sự kiện. Kiểm tra xoay máy, bàn phím, thanh địa chỉ và hộp xin quyền. Kiểm tra thông báo trước khi bắt đầu trên trình duyệt thiếu toàn màn hình.
- Chỉ dùng cảnh thử có đồng ý. Khi bật phát hiện điện thoại, kiểm tra một lần xuất hiện kéo dài, hai lần cách nhau, phản sáng, ánh sáng yếu, máy tính cầm tay, ví và điều khiển. Đo tỷ lệ bỏ sót, nhận nhầm và tốc độ xử lý trên máy yếu trước khi bật tính vi phạm 11. Camera giả màu xám chỉ kiểm tra được việc nạp mô hình và luồng giám sát.
