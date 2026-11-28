# ADR 0010: Vòng lặp nền chạy trong một tiến trình máy chủ

- Ngày: 28/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.5, US-23

## Bối cảnh

Hệ thống cần một vòng lặp nền để gửi thông báo khi ca thi được giao hoặc sắp mở, và tự nộp những bài mà trình duyệt không nộp kịp. Bản cài đặt của đồ án chỉ có một tiến trình máy chủ (HD mục 14).

## Quyết định

- Vòng lặp (`Scheduler` trong `server/src/scheduler/`) chạy trong chính tiến trình API, mỗi 30 giây, bật cùng máy chủ và dừng trước khi máy chủ tắt (chờ lượt đang chạy xong).
- Vòng lặp chỉ làm việc có tác dụng phụ. Trạng thái ca thi không bao giờ do nó đổi: trạng thái luôn suy ra từ giờ máy chủ (US-21).
- Mỗi việc chạy lại nhiều lần vẫn an toàn:
  - Thông báo: trước khi gửi, câu `UPDATE ca_thi SET da_thong_bao_… = 1 WHERE id = ? AND da_thong_bao_… = 0 AND <còn đến hạn>` phải đổi đúng một dòng. Lượt nào không đổi được dòng thì bỏ qua. Ca đã hủy, đã đóng hoặc đã dời giờ vì thế không được báo.
  - Tự nộp: bài được khóa (`SELECT … FOR UPDATE`) và kiểm tra lại `dang_lam` cùng hạn nộp trước khi chấm, nên nộp từ trình duyệt và từ vòng lặp không bao giờ chồng nhau.
- Một ca hay một bài lỗi được ghi log kèm mã, các ca và bài khác vẫn chạy tiếp.

## Hệ quả

- Không cần hàng đợi hay khóa phân tán. Chạy hai lượt cùng lúc trong một tiến trình cũng không gửi trùng (có test).
- Nếu sau này chạy nhiều tiến trình máy chủ, cách claim trên vẫn không gửi trùng, nhưng mọi tiến trình sẽ cùng quét CSDL mỗi 30 giây. Khi đó nên chuyển sang một hàng đợi có khóa (ví dụ BullMQ trên Redis) hoặc chỉ bật vòng lặp ở một tiến trình.
- Cờ được đặt trước khi gửi, nên nếu ghi thông báo lỗi giữa chừng thì lần đó mất (nhiều nhất một lần, không gửi trùng). Lỗi được ghi log kèm mã ca.
