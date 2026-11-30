# ADR 0016: Đồng ý của phụ huynh cho học sinh dưới 16 tuổi

- Ngày: 30/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.10, ADR 0015, US-41

## Bối cảnh

Học sinh dưới 16 tuổi (tính từ `ngay_sinh` lúc vào thi) cần thêm đồng ý của phụ huynh trước khi camera được bật. Phụ huynh nhận thư có liên kết `/dong-y/:token` hạn 7 ngày; CSDL chỉ lưu giá trị băm của token. Chưa có đồng ý thì camera tắt nhưng học sinh vẫn làm bài; G8 hiện "Camera tắt". Trường phổ thông mà thiếu ngày sinh thì bắt nhập trước.

## Quyết định

- **Tuổi:** `needsParentConsent` (`shared/age.ts`) tính số năm tròn tới ngày hôm đó theo múi giờ của trường (sinh 29/2 thì tròn tuổi vào 1/3 năm không nhuận). Không có ngày sinh thì coi là đủ tuổi: trường đại học không hỏi ngày sinh, còn trường phổ thông đã bắt nhập ở `/hoan-tat-ho-so`, và máy chủ từ chối vào thi bằng 409 `BIRTH_DATE_REQUIRED` khi vẫn thiếu.
- **Thứ tự:** học sinh tự đồng ý trước (US-40), sau đó mới nhập email phụ huynh (`POST /api/me/consent/parent`). Mỗi yêu cầu tạo một dòng `DONG_Y` (`phu_huynh`, `email`) chưa có `luc`, với `token_hash` (SHA-256 của 32 byte ngẫu nhiên) và `token_het_han` = 7 ngày. Gửi lại thì xóa yêu cầu đang chờ, nên liên kết cũ hết dùng được. Tối đa một thư mỗi phút cho mỗi học sinh, kiểm trong giao dịch khóa dòng người học (hai yêu cầu cùng lúc chỉ gửi một thư). Phụ huynh đã đồng ý (cùng phiên bản) thì từ chối yêu cầu mới (409 `PARENT_ALREADY_AGREED`); email trùng email của học sinh bị từ chối. Đồng ý của phụ huynh cho phiên bản cũ không che yêu cầu mới.
- **Thư:** gửi qua `Mailer` (Mailpit khi phát triển), nêu tên học sinh, tên trường, liên kết, hạn và việc học sinh vẫn làm bài được nếu phụ huynh không đồng ý. Không có dữ liệu cá nhân nào khác.
- **Trang của phụ huynh** (`/dong-y/:token`, công khai): gửi token trong thân yêu cầu (`POST /api/parent-consent/view`, `/agree`), không đặt trong URL của API, để không lọt vào log máy chủ. Phụ huynh đọc nội dung (cùng `ConsentText` học sinh đã đọc), nhập họ tên, chọn quan hệ (Bố, Mẹ, Người giám hộ) và bấm "Tôi đồng ý". Ghi `ho_ten_nguoi_dong_y`, `quan_he`, `luc` bằng cập nhật có điều kiện `luc IS NULL`, nên chỉ ghi được một lần. Liên kết hết hạn, không tồn tại hay đã bị thay đều trả trạng thái `het_han` như nhau.
- **Camera:** `cameraConsentAt` của học sinh dưới 16 tuổi chỉ có khi có cả đồng ý của học sinh lẫn của phụ huynh (cùng phiên bản nội dung). Giá trị là thời điểm muộn hơn trong hai đồng ý. Không có thì `BAI_THI.dong_y_luc` rỗng: camera tắt, không ảnh bằng chứng, giám sát trình duyệt vẫn chạy (ADR 0015).
- **Rút lại:** học sinh rút lại chỉ rút đồng ý của chính mình. Đồng ý của phụ huynh vẫn được lưu, nên khi học sinh đồng ý lại thì camera dùng lại được mà không cần thư mới.
- **G8 "Camera tắt":** tín hiệu sống mang `cameraOn`; máy chủ lưu vào `BAI_THI.camera_bat`, và luôn coi là tắt khi bài không có `dong_y_luc`. Như vậy nhãn đúng cho mọi trường hợp: chưa có đồng ý của phụ huynh, đã rút lại, không bật camera tùy chọn, hay camera bị rút giữa bài.

## Hệ quả

- Máy chủ không xác minh được người mở liên kết đúng là phụ huynh: đó là giới hạn của xác nhận qua email, như HD 8.10 cho phép (`cach_xac_nhan = email`).
- Thời điểm gửi thư suy ra từ `token_het_han − 7 ngày`, nên đổi thời hạn liên kết sẽ làm sai phép tính giới hạn một phút của các yêu cầu đang chờ (chỉ ảnh hưởng trong một phút).
- Kịch bản E2E 11 cần Mailpit; thiếu thì test được bỏ qua.
- Đường dẫn trang `/dong-y/<token>` có thể bị máy chủ tĩnh hoặc proxy ghi log khi triển khai (API thì không). Bản 7 cần tắt log đường dẫn này ở Caddy và đặt `Referrer-Policy: no-referrer`.
- Học sinh vẫn gửi được thư tới một địa chỉ bất kỳ (tối đa một thư mỗi phút). Chấp nhận cho đồ án; triển khai thật nên thêm hạn mức theo ngày.
