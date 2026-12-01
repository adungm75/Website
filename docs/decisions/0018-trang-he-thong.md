# ADR 0018: Trang Hệ thống: mặc định giám sát, cấu hình AI và nhật ký

- Ngày: 01/12/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 6 (`CAU_HINH_GIAM_SAT`), 8.12, 8.14, 9.1; US-51; ADR 0017

## Bối cảnh

Q3 cho quản trị viên đổi mặc định giám sát, nhà cung cấp AI và hạn mức, và xem nhật ký lọc theo người, hành động, thời gian. Giá trị mới phải có hiệu lực cho ca thi tạo sau, và mọi thay đổi ghi `NHAT_KY`. Trước đó, mặc định giám sát nằm cứng trong `DEFAULT_SESSION_CONFIG`, còn AI chỉ đọc biến môi trường.

## Quyết định

- **Nơi lưu:** bảng khóa – giá trị `CAU_HINH_GIAM_SAT` (HD mục 6). Khóa `session_proctoring` giữ phần `giam_sat` mặc định của ca thi: bật giám sát, camera, loại vi phạm được tính, toàn màn hình. Khóa `ai` giữ `{ provider, dailyLimit }`. Không thêm bảng hay migration. Bảng này vốn là cấu hình toàn hệ thống, nên dùng chung cho AI.
- **Chưa có giá trị lưu** thì dùng mặc định mục 8.4 (`DEFAULT_SESSION_CONFIG.proctoring`) và biến môi trường (`AI_PROVIDER`, `AI_DAILY_LIMIT_PER_TEACHER`). Giá trị lưu không đọc được cũng quay về mặc định này.
- **Có hiệu lực cho ca tạo sau:** mỗi ca thi đã lưu bản cấu hình riêng trong `CA_THI.cau_hinh`, nên đổi mặc định không ảnh hưởng ca cũ. Có hai đường lấy mặc định mới:
  - Biểu mẫu G7 lấy qua `GET /api/session-defaults`. Nếu không tải được thì biểu mẫu vẫn mở với mặc định chung và báo cho người dạy biết.
  - `POST /api/sessions` không gửi `config.proctoring`, hoặc chỉ gửi một phần, thì máy chủ điền phần còn thiếu bằng mặc định đã lưu.
- **Ngưỡng camera:** `thoi_gian_vang_mat_giay` (1–60 giây, mặc định 3) và `goc_quay_dau_do` (15–80°, mặc định 35) nằm trong phần giám sát của cấu hình, gọi là `thresholds`. Mỗi ca lưu bản sao của mình. Trang thi nhận ngưỡng qua `GET /api/attempts/:id`, và `CameraRules` nhận chúng qua constructor. Ca tạo trước khi có trường này dùng mặc định mục 8.9.
- Các ngưỡng phía máy chủ vẫn là hằng số trong `shared`: cửa sổ gộp 3 giây, nhịp tín hiệu sống 10 giây, mất tín hiệu sau 30 giây. Chúng gắn với máy trạng thái vi phạm (ADR 0011) và với mức tải của máy chủ, nên không cho đổi khi chạy. Hai ngưỡng camera là thứ cần chỉnh sau khi đo báo động giả bằng bộ video.
- **Ca tạo bằng API mà chỉ nêu một phần giám sát** (ví dụ chỉ `enabled`): các trường còn lại lấy từ mặc định của quản trị viên, không lấy mục 8.4. `SessionsService.create` gộp hai phần này qua `ProctoringDefaultsSource`.
- **`PATCH /api/admin/proctoring-defaults` gửi đủ mọi trường.** Thiếu trường thì trả 400, không âm thầm đưa trường đó về mặc định.
- **Nhà cung cấp AI:**
  - Lúc khởi động, máy chủ tạo sẵn mọi nhà cung cấp đã có khóa (Mock luôn có). Q3 chỉ cho chọn trong số đó. Chọn nhà chưa có khóa thì bị trả 400 `AI_PROVIDER_UNAVAILABLE`.
  - `SwitchableAiProvider` (Adapter) hỏi lựa chọn hiện tại ở mỗi lần gọi, nên đổi xong là có hiệu lực ngay, không cần khởi động lại. Nhà dự phòng vẫn theo `AI_FALLBACK_PROVIDER`.
  - Khóa API vẫn chỉ nằm trong biến môi trường, không bao giờ lưu CSDL hay gửi xuống trình duyệt.
- **Hạn mức:** `AiService` đọc hạn mức hiện tại ở mỗi lượt, qua `SettingsService`.
- **Nhật ký:** `GET /api/admin/audit-log` lọc theo:
  - một phần tên hoặc email người thực hiện (escape ký tự `%`, `_`);
  - đúng mã hành động;
  - khoảng thời gian (gồm cả hai đầu). Giao diện đổi ngày của trường thành trọn ngày theo múi giờ trường.

  Kết quả xếp mới nhất trước, mỗi trang 50 dòng. Hai hành động mới là `settings.proctoring` và `settings.ai`; cả hai ghi giá trị trước và sau.

## Hệ quả

- Mặc định giám sát hiện đọc CSDL mỗi lần mở G7 và mỗi lần tạo ca; mỗi lượt AI cũng đọc cấu hình AI một lần. Cả hai đều chỉ là một truy vấn nhỏ theo khóa chính.
- Muốn thêm nhà cung cấp thì vẫn phải thêm khóa vào biến môi trường rồi khởi động lại máy chủ; Q3 chỉ chọn trong những nhà đã có khóa.
