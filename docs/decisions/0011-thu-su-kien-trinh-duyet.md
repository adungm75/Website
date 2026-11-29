# ADR 0011: Thu sự kiện trình duyệt và tín hiệu sống

- Ngày: 29/11/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.7, 8.8, mục 9.2 của `docs/design.md`, US-31, US-32

## Bối cảnh

US-31 yêu cầu trang thi gửi sự kiện loại 04, 05, 07, 08, 09, 10 và gửi tín hiệu sống mỗi 10 giây; máy chủ ghi nhận khi mất tín hiệu quá 30 giây. Đặc tả chưa nói vài điểm: cách tách "chuyển tab" với "thu nhỏ cửa sổ", "vùng thi" là vùng nào, trình duyệt có tự bật toàn màn hình không, và "ghi nhận bất thường" lưu ở đâu.

## Quyết định

- **Đường truyền:** sự kiện và tín hiệu sống đi qua Socket.IO (`proctor:event`, `attempt:heartbeat`). Khi mất mạng, Socket.IO tự giữ sự kiện và gửi lại sau; tín hiệu sống gửi kiểu volatile (bỏ khi chưa kết nối), vì tín hiệu tới muộn không còn ý nghĩa. Máy chủ chỉ trả về `{ kept }`, không bao giờ trả số đếm hay mức vi phạm.
- **Ánh xạ trên máy tính:** trang bị ẩn (`visibilitychange`) là 04. Trình duyệt không phân biệt được chuyển tab với thu nhỏ cửa sổ, nên thu nhỏ cũng là 04. Rời trang (`pagehide`: đóng tab, chuyển trang) là 05. `blur` là 07. Con trỏ rời khỏi cả trang (`mouseleave` trên `<html>`) là 08, để việc di chuột giữa thanh đầu trang và câu hỏi không bị tính. Phím PrintScreen là 09. Thoát toàn màn hình là 10.
- **Trên điện thoại:** chỉ gửi 05 khi trang bị ẩn, theo HD mục 8.7: không dựa vào `pagehide`, không có 07, 08, 09. Loại 10 chỉ có khi trình duyệt có toàn màn hình (Android). Máy chủ cũng bỏ các loại thiết bị đó không phát hiện được (`browserTypesOf`), dù trình duyệt có gửi.
- **Toàn màn hình:** trình duyệt chỉ cho vào toàn màn hình khi người dùng bấm, nên trang thi trên máy tính hiện dải "Vào toàn màn hình" khi ca thi yêu cầu. Thoát ra thì dải đổi thành "Vào lại toàn màn hình". Dải không chặn việc làm bài.
- **Máy chủ chỉ giữ sự kiện hợp lệ:** đúng bài của chính người học, bài còn `dang_lam`, ca thi bật giám sát, loại thiết bị đó phát hiện được. Giới hạn tần suất giữ trong bộ nhớ (`EventBudget`): mỗi tài khoản 60 sự kiện và 12 tín hiệu sống mỗi phút, kiểm tra trước khi đọc CSDL (mã bài bịa cũng không làm CSDL bận); mỗi bài giữ tối đa 30 sự kiện mỗi phút. Sự kiện được ghi theo giờ máy chủ; giờ của thiết bị chỉ lưu kèm trong `chi_tiet`.
- **Đếm (US-32):** `ViolationStateMachine` là lớp thuần, chạy trong transaction giữ khóa dòng `bai_thi`, nên các sự kiện của một bài được xét lần lượt và không bao giờ sau khi bài đã nộp hoặc quá hạn. Sự kiện cách sự kiện đầu của nhóm không quá 3 giây thì gộp vào vi phạm đó. Cửa sổ tính từ sự kiện đầu, để một chuỗi sự kiện liên tục không kéo dài một nhóm mãi. Sự kiện thô lưu trong `chi_tiet.events`, tối đa 20 mỗi vi phạm. Nhóm được tính ngay khi có một sự kiện thuộc loại ca thi tính; nếu nhóm đang chưa tính thì nó lấy loại của sự kiện đó. Mức bằng số lần đã tính cộng một; `so_vi_pham` không vượt 3; mức 4 dừng bài (`cach_nop = dung_bai`, chấm phần đã lưu, `bi_dung`). Vi phạm đã gỡ (`da_go`) không nhận sự kiện gộp. Sự kiện của cùng một bài xếp hàng trong tiến trình (`AttemptQueue`, tối đa 10 chờ), nên mỗi bài chỉ có một transaction chờ khóa: một loạt sự kiện cùng lúc không chiếm hết pool kết nối của người khác. Đề chỉ được đọc trước khóa khi `so_vi_pham` đã là 3 (lần dừng cần chấm).
- **Mất tín hiệu:** mỗi tín hiệu sống ghi `BAI_THI.lan_tin_hieu_cuoi` theo giờ máy chủ và xóa `mat_tin_hieu_luc`. Vòng lặp nền (ADR 0010) đặt `mat_tin_hieu_luc` một lần cho bài đang làm đã im quá 30 giây. Bài chưa gửi tín hiệu nào thì tính từ lúc bắt đầu. Mất tín hiệu không phải vi phạm (không có loại 06).

## Hệ quả

- `mat_tin_hieu_luc` chỉ giữ trạng thái hiện tại: tín hiệu sống kế tiếp xóa nó, nên sau khi có mạng lại không còn dấu vết bài từng mất tín hiệu. Nếu trang giám sát (US-34) cần lịch sử thì thêm bản ghi riêng khi đó.
- Vòng lặp chạy mỗi 30 giây, nên `mat_tin_hieu_luc` có thể được đặt chậm tới 30 giây. Trang giám sát (US-34) muốn biết ngay thì dùng `signalLost()` trên `lan_tin_hieu_cuoi`.
- Giới hạn tần suất mất khi máy chủ khởi động lại. Điều này chỉ cho một bài thêm một lượt 30 sự kiện, chấp nhận được.
- Tải lại trang (F5) trên máy tính gây cả `pagehide` (05) và trang bị ẩn (04). Hai sự kiện gộp thành một, nhưng vẫn là một vi phạm. Đặc tả coi rời trang là vi phạm và trình duyệt không phân biệt tải lại với đóng tab; người dạy gỡ được nếu nhầm (US-36).
- Sự kiện gửi lúc mất mạng có thể tới sau, nhưng vẫn được ghi theo giờ máy chủ lúc nhận. Nếu bài đã nộp thì sự kiện bị bỏ.
