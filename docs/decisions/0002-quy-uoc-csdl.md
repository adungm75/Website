# ADR 0002: Quy ước cơ sở dữ liệu

- Ngày: 16/11/2026
- Trạng thái: Chấp nhận

## Bối cảnh

`HUONG_DAN_XAY_DUNG.md` mục 0.3 và mục 6 yêu cầu tên bảng và cột tiếng Việt không dấu, `snake_case`, "tên bảng viết hoa trong tài liệu", còn mã nguồn đặt tên tiếng Anh. Mục 6 để ngỏ kiểu khóa chính ("chuỗi cuid/uuid hoặc số tự tăng, thống nhất trong toàn bộ schema").

## Quyết định

1. **Tên trong mã là tiếng Anh, tên trong CSDL là tiếng Việt.** Model và field của Prisma đặt tên tiếng Anh (`User.birthDate`), ánh xạ sang tên tiếng Việt bằng `@@map`/`@map` (`nguoi_dung.ngay_sinh`).
2. **Tên bảng trong MySQL viết thường** (`nguoi_dung`), tài liệu vẫn viết hoa (`NGUOI_DUNG`). Lý do: MySQL trên Windows luôn chạy với `lower_case_table_names=1` (tự đổi tên bảng thành chữ thường), trên Linux mặc định phân biệt hoa thường. Tên viết thường là cách duy nhất để cùng một bộ migration chạy đúng ở cả máy phát triển Windows lẫn Docker/VPS Linux.
3. **Khóa chính là chuỗi `cuid`** cho mọi bảng (trừ bảng liên kết dùng khóa kép và `CAU_HINH_GIAM_SAT` dùng `khoa`). Lý do: Better Auth dùng khóa chuỗi cho bảng người dùng; khóa không đoán được nên an toàn hơn khi xuất hiện trên URL (`/lam-bai/:attemptId`).
4. **`CAU_HINH_TRUONG` chỉ có một dòng** với `id = 'default'`, nên ghi bằng upsert là đủ.
5. **Điểm số lưu kiểu `Float`**; làm tròn 2 chữ số khi chấm. Không dùng `Decimal` vì giá trị nhỏ, chỉ cần 2 chữ số, và `Float` chuyển sang JSON trực tiếp.
6. **Loại vi phạm (`VI_PHAM.loai`) là chuỗi 2 ký tự `'01'`…`'10'`**, không phải enum, vì tên enum không được bắt đầu bằng chữ số; giá trị được kiểm tra bằng Zod.
7. **Thời gian lưu theo UTC** (`DATETIME(3)`); ngày thuần (ngày sinh, ngày bắt đầu kì) lưu kiểu `DATE` với giá trị nửa đêm UTC để không lệch ngày theo múi giờ. Có test kiểm tra trên máy múi giờ +7.
8. **Thêm so với mục 6.1:** `cap_nhat_luc` ở các bảng của Better Auth; `ho_ten_nguoi_dong_y` ở `DONG_Y` (mục 8.10 yêu cầu phụ huynh nhập họ tên); `tao_luc` ở `CA_THI` (để biết giờ giao khi `giao_luc` trống); chỉ mục `BAI_THI (trang_thai, han_nop_luc)` cho vòng lặp nền.

## Hệ quả

- Viết SQL tay phải dùng tên bảng chữ thường.
- Test API làm trống bảng bằng `DELETE` (không bảng nào dùng `AUTO_INCREMENT`), nhanh hơn `TRUNCATE` khoảng 25 lần trên máy phát triển.
