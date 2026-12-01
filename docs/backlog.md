# Product backlog

Quy trình: phát triển tăng dần, Scrum rút gọn cho một người. Không đặt lịch cố định; tiến độ đo bằng **story point** (thang Fibonacci). Mỗi bản tăng trưởng kết thúc bằng một bản chạy được, có tag `v0.<số bản>`.

- Tiêu chí chấp nhận của từng user story: `docs/srs.md`.
- Thứ tự theo phụ thuộc. Bản 6 chỉ cần Bản 3, có thể làm trước Bản 4–5 nếu cần.
- Ưu tiên khi thiếu thời gian: Bản 0–4 là phần lõi; thu gọn Bản 6–7 trước (giữ nhập đề bằng văn bản và Excel, bớt phần AI).

Trạng thái: ☐ chưa làm · ◐ đang làm · ☑ xong.

## Tổng quan

| Bản | Nội dung | Điểm | Xong | Tag |
|---|---|---:|---:|---|
| 0 | Nền tảng | 8 | 8 | `v0.0` |
| 1 | Tài khoản | 23 | 23 | `v0.1` |
| 2 | Học vụ và câu hỏi | 37 | 37 | `v0.2` |
| 3 | Ca thi và làm bài | 45 | 45 | `v0.3` |
| 4 | Giám sát trình duyệt | 32 | 32 | `v0.4` |
| 5 | AI camera và đồng ý | 18 | 18 | `v0.5` |
| 6 | Nhập đề và trợ lý AI | 37 | 37 | `v0.6` |
| 7 | Hoàn thiện | 13 | 13 | |
| | **Tổng** | **213** | **213** | |

Velocity: ghi sau mỗi bản ở `docs/retro.md`.

## Bản 0 – Nền tảng (8)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-01 | Khung dự án và công cụ chất lượng (monorepo, lint, test, CI) | 2 | ☑ |
| US-02 | Cơ sở dữ liệu đầy đủ và dữ liệu mẫu khung | 2 | ☑ |
| US-03 | Khung máy chủ (health, time, lỗi thống nhất, Clock, Socket.IO) | 2 | ☑ |
| US-04 | Khung giao diện (token, layout, đường dẫn, tên gọi) | 2 | ☑ |

Demo: trang chủ chạy; `dev.cmd` (Windows không Docker) lên được cả hệ thống. Phần `docker compose up` và CI trên GitHub **chưa kiểm thử** (xem `PROGRESS.md`).

## Bản 1 – Tài khoản (23)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-05 | Đăng ký và đăng nhập bằng email, mật khẩu; xác minh email bằng mã | 5 | ☑ |
| US-06 | Đăng nhập bằng số điện thoại, OTP giả ghi ra log | 3 | ☑ |
| US-07 | Đăng nhập bằng Google, Microsoft (kiểm tra tenant); liên kết tài khoản theo email đã xác minh | 5 | ☑ |
| US-08 | Quên mật khẩu; giới hạn tần suất đăng nhập và OTP | 2 | ☑ |
| US-09 | Vai trò và phân quyền; quản trị cấp quyền người dạy (Q1) | 3 | ☑ |
| US-10 | Trang tài khoản (C2) | 3 | ☑ |
| US-11 | `/api/config`; nhập ngày sinh lần đầu ở trường phổ thông; đăng nhập nhanh khi dev | 2 | ☑ |

Demo: đăng nhập được bằng email, số điện thoại (OTP giả), và Google/Microsoft khi có khóa. Google và Microsoft mới thử với máy chủ nhà cung cấp giả lập, chưa thử với khóa thật.

## Bản 2 – Học vụ và câu hỏi (37)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-12 | Cấu hình trường, năm học, kì học, môn học (Q2) | 5 | ☑ |
| US-13 | Bộ chọn kì học chung; kì đã kết thúc chỉ xem | 1 | ☑ |
| US-14 | Lớp học và mã tham gia (G2, H2) | 5 | ☑ |
| US-15 | Nhập danh sách người học bằng Excel; thêm theo lớp gốc | 5 | ☑ |
| US-16 | Schema câu hỏi chung và quy tắc kiểm tra | 3 | ☑ |
| US-17 | Ngân hàng câu hỏi 4 loại, trình soạn có xem trước (G3) | 8 | ☑ |
| US-18 | Chấm điểm bốn loại câu (Strategy) | 3 | ☑ |
| US-19 | Xáo trộn có khóa vị trí | 2 | ☑ |
| US-20 | Đề thi: chọn câu, rút ngẫu nhiên, điểm từng câu, nhân bản (G6) | 5 | ☑ |

Demo: tạo lớp trong kì hiện tại cho cả đại học và phổ thông; tạo đủ 4 loại câu và chấm đúng.

## Bản 3 – Ca thi và làm bài (45)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-21 | Trạng thái ca thi theo giờ, ràng buộc giờ, hạn nộp | 3 | ☑ |
| US-22 | Lên lịch ca thi, sửa lịch có nhật ký, hủy (G7) | 8 | ☑ |
| US-23 | Vòng lặp nền 30 giây: thông báo và tự nộp quá hạn | 5 | ☑ |
| US-24 | Thông báo trong web và email | 3 | ☑ |
| US-25 | Lịch thi của người học (H1) | 3 | ☑ |
| US-26 | Chuẩn bị và vào thi (H3) | 5 | ☑ |
| US-27 | Làm bài trên máy tính và điện thoại (H4) | 8 | ☑ |
| US-28 | Tự lưu, mất mạng, đồng bộ | 5 | ☑ |
| US-29 | Nộp bài, hết giờ tự nộp, chấm điểm | 3 | ☑ |
| US-30 | Kết quả và xem lại theo chế độ (H5) | 2 | ☑ |

Demo: ca thi tự hiện ra đúng giờ; làm hết một đề trên điện thoại; hết giờ tự nộp.

## Bản 4 – Giám sát trình duyệt (32)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-31 | Thu sự kiện trình duyệt 04–10, tín hiệu định kỳ, toàn màn hình | 5 | ☑ |
| US-32 | Máy trạng thái vi phạm 4 bước, gộp 3 giây, loại được tính | 5 | ☑ |
| US-33 | Bốn mức vi phạm trên giao diện người học | 5 | ☑ |
| US-34 | Giám sát trực tiếp trên máy tính (G8) | 8 | ☑ |
| US-35 | Giám sát trên điện thoại | 3 | ☑ |
| US-36 | Gỡ vi phạm, mở lại bài, cộng thêm phút, nhật ký | 3 | ☑ |
| US-37 | Âm báo và thông báo đẩy (Web Push) | 3 | ☑ |

Demo: lần 3 báo đỏ, lần 4 tự nộp; người dạy thấy ngay trên máy tính và điện thoại, nhận thông báo đẩy.

## Bản 5 – AI camera và đồng ý (18)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-38 | AI camera trong Web Worker (hành vi 01–03), kiểm tra camera ở H3 | 5 | ☑ |
| US-39 | Ảnh bằng chứng: chụp, tải lên, URL có chữ ký, người học xem ảnh của mình | 5 | ☑ |
| US-40 | Màn hình đồng ý giám sát, rút đồng ý | 3 | ☑ |
| US-41 | Đồng ý của phụ huynh qua email; camera tắt khi chưa đủ đồng ý | 3 | ☑ |
| US-42 | Xóa ảnh khi hết kì; công cụ `eval:camera` | 2 | ☑ |

Demo: phát hiện 2 người trong khung hình; học sinh chưa có đồng ý phụ huynh thì camera không bật.

## Bản 6 – Nhập đề và trợ lý AI (37)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-43 | Bộ đọc đề dán văn bản (quy ước Aiken nới cho tiếng Việt) | 5 | ☑ |
| US-44 | Bộ đọc Word và Excel, file mẫu | 5 | ☑ |
| US-45 | Nhập đề: xem trước chia đôi, sửa, tạo đề từ bản nháp (G4) | 8 | ☑ |
| US-46 | Adapter AI: Groq, OpenRouter, Ollama, Mock; JSON schema; dự phòng; hạn mức | 8 | ☑ |
| US-47 | Trợ lý AI: trò chuyện streaming và bản nháp bộ đề (G5) | 8 | ☑ |
| US-48 | "Nhờ AI chuẩn hóa" ở G4 | 3 | ☑ |

Demo: dán một đề có đáp án thành ca thi đã lên lịch; từ một câu hỏi trong khung trò chuyện ra bộ đề nháp.

## Bản 7 – Hoàn thiện (13)

| Mã | User story | Điểm | Trạng thái |
|---|---|---:|:---:|
| US-49 | Tổng quan của người dạy (G1) | 2 | ☑ |
| US-50 | Kết quả, thống kê, xuất Excel (G9) | 5 | ☑ |
| US-51 | Trang hệ thống: mặc định giám sát, AI, nhật ký (Q3) | 3 | ☑ |
| US-52 | Rà soát giao diện và truy cập; k6; bảo mật; triển khai production; README | 3 | ☑ |

Demo: toàn bộ hệ thống chạy bằng `docker compose up`; sẵn sàng đưa lên VPS.
