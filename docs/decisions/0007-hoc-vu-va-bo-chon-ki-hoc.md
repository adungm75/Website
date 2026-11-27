# ADR 0007: Quy tắc học vụ và bộ chọn kì học (Bản 2, US-12, US-13)

- Ngày: 27/11/2026
- Trạng thái: Chấp nhận

## Bối cảnh

`HUONG_DAN_XAY_DUNG.md` mục 8.2 yêu cầu học vụ theo năm học → kì học → lớp, có một bộ chọn kì học chung ở thanh đầu trang người dạy, và kì `da_ket_thuc` chỉ còn xem. Đặc tả chưa nói kì nào được chọn sẵn, lựa chọn được nhớ ở đâu, và ngày của kì có phải nằm trong năm học hay không.

## Quyết định

1. **Kì học nằm trong khoảng ngày của năm học.** Năm học không thu hẹp được nếu làm một kì của nó lọt ra ngoài. Ngày kết thúc bằng ngày bắt đầu là hợp lệ.
2. **Kết thúc kì là một chiều.** Kì `da_ket_thuc` không đổi lại thành `dang_hoc` được, vì hết kì kéo theo việc xóa ảnh vi phạm (mục 8.10). Tên và ngày vẫn sửa được để chữa lỗi gõ.
3. **Module khác hỏi `academic.assertTermOpen(termId)`** trước khi thêm dữ liệu vào một kì (tạo lớp ở US-14, giao bài ở Bản 3). Kì đã kết thúc thì trả 409 `TERM_CLOSED`; việc đọc không bị chặn.
4. **Kì được chọn sẵn:** kì người dùng đã chọn lần trước nếu còn tồn tại; nếu không thì kì `dang_hoc` mới nhất (theo ngày bắt đầu); nếu không có thì kì mới nhất.
5. **Lựa chọn nằm trong khung trang của người dạy và quản trị viên** (một React context ở `StaffLayout`), nên giữ nguyên khi chuyển trang. Lựa chọn cũng được lưu ở `localStorage` của trình duyệt. Mất lựa chọn (chế độ riêng tư, xóa dữ liệu trang) chỉ làm bộ chọn trở về kì mặc định. Không lưu ở máy chủ vì đây chỉ là tiện ích hiển thị.
6. **Bộ chọn đọc `GET /api/terms`**, cho mọi người đã đăng nhập (người học sẽ cần khi xem lịch theo kì). Danh sách môn `GET /api/subjects` chỉ cho người dạy và quản trị viên.

## Hệ quả

- Danh sách lớp, ca thi, kết quả ở các bản sau đọc kì qua `useSelectedTerm()` rồi gửi `termId` lên API.
- Hai yêu cầu song song (thu hẹp năm học và tạo kì cùng lúc) vẫn có thể lọt kiểm tra ngày. Đây là thao tác của quản trị viên, hiếm khi xảy ra nên chấp nhận.
