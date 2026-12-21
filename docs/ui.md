# Thiết kế giao diện

> Tài liệu môn học (mục 16 của `HUONG_DAN_XAY_DUNG.md`): token, điều hướng và 19 màn hình.
> Phần 10 dưới đây được chép nguyên văn từ mục 10 của file hướng dẫn và giữ nguyên số mục (10.1–10.9)
> để các tham chiếu "mục 10.x" trong mã và tài liệu khác vẫn đúng. Khi thiết kế đổi, sửa ở đây trước rồi mới sửa mã.
> Phụ lục A ở cuối ghi cách các token được cài đặt trong mã.

## 10. Thiết kế giao diện

Bản vẽ tham khảo đã có trên bảng thiết kế của người dùng (8 màn hình: làm bài trên máy tính, làm bài trên điện thoại, bảng câu hỏi có nút Nộp bài, cảnh báo 2/3, báo đỏ 3/3, dừng bài, giám sát trên máy tính, giám sát trên điện thoại). **Mục này mô tả đủ để dựng lại đúng bản vẽ**. Ghi lại toàn bộ mục 10 vào `docs/ui.md`.

### 10.1 Nguyên tắc chung

- **Chế độ thi tối giản:** khi làm bài, ẩn mọi điều hướng; chỉ còn câu hỏi, đồng hồ, trạng thái lưu, số cảnh báo và (trên máy tính) nút Nộp bài.
- **Giao diện sáng và tối** dùng chung trên mọi trang. Nút hình mặt trăng hoặc mặt trời ở đầu trang chuyển giao diện ngay, kể cả trong lúc làm bài. Trình duyệt lưu lựa chọn cho lần sau. Lần đầu mở trang, hệ thống dùng thiết lập cũ của màn hình làm bài nếu có, hoặc theo chế độ của thiết bị.
- **Màu trạng thái dành riêng:** vàng cho cảnh báo, đỏ cho báo đỏ và dừng bài, xanh lá cho bình thường/đã lưu/đã nộp. Màu chủ đạo xanh dương; **nút thường không bao giờ màu đỏ**.
- **Không chỉ dựa vào màu:** mọi trạng thái có chữ đi kèm ("Cảnh báo 2/3") và/hoặc biểu tượng.
- **Dùng tốt trên điện thoại:** vùng bấm cao tối thiểu 44 px; chữ câu hỏi từ 16 px; không có thao tác chỉ làm được bằng chuột; bấm vào chỗ nào trong thẻ đáp án cũng chọn được.
- **Một bộ chọn kì học chung** cho người dạy ở thanh đầu trang.
- **Đủ 4 trạng thái cho mỗi trang:** đang tải (skeleton), trống (kèm việc nên làm), lỗi (kèm nút thử lại), mất mạng.
- **Quizz AI** dùng logo từ `logo.png` cho thanh điều hướng, tab trình duyệt và biểu tượng khi cài web. Bấm logo để về trang chính của vai trò hiện tại.
- Trang `/` và `/dang-nhap` dùng chung màn hình. Máy tính đặt phần giới thiệu bên trái và biểu mẫu bên phải. Điện thoại đặt biểu mẫu ngay sau tiêu đề. Trạng thái máy chủ chỉ dành cho vận hành.
- Không emoji trong giao diện. Biểu tượng dùng bộ nét (lucide-react), có `aria-hidden` khi chỉ để trang trí; nút chỉ có biểu tượng phải có `aria-label`.
- Truy cập: dùng phần tử thật (`button`, `input`, `label`, `fieldset/legend`), focus thấy rõ, điều khiển được bằng bàn phím, hộp cảnh báo dùng `role="alertdialog"`.

### 10.2 Token thiết kế

Các biến CSS trong Tailwind/shadcn dùng bảng màu sáng dưới đây và được định nghĩa lại cho giao diện tối.

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--primary` | `#2563EB` | Nút chính, câu đã làm, liên kết, tên hệ thống |
| `--primary-hover` | `#1D4ED8` | Hover/pressed của nút chính |
| `--primary-soft` | `#EFF6FF` | Nền thẻ đáp án đang chọn, nền mục điều hướng hiện tại, nền đồng hồ |
| `--primary-strong-text` | `#1E3A8A` / `#1E40AF` | Chữ trên nền primary-soft |
| `--bg` | `#F8FAFC` | Nền trang |
| `--surface` | `#FFFFFF` | Thẻ, thanh đầu trang |
| `--text` | `#0F172A` | Chữ chính |
| `--text-secondary` | `#475569` | Chữ phụ |
| `--text-muted` | `#64748B` | Chú thích, biểu tượng |
| `--border` | `#E2E8F0` | Viền thẻ |
| `--border-strong` | `#CBD5E1` | Viền ô đáp án, nút phụ |
| `--neutral-chip` | nền `#F1F5F9`, chữ `#334155`, viền `#94A3B8` | Nhắc nhở 1/3, chip trung tính |
| `--warning` | `#D97706`; nền `#FFFBEB`; chữ `#92400E`; viền nhạt `#FDE68A` | Cảnh báo 2/3, "Cần chú ý", đánh dấu xem lại |
| `--danger` | `#DC2626`; nền `#FEF2F2`; chữ `#991B1B`; viền nhạt `#FECACA`; đậm `#991B1B` | Báo đỏ 3/3, dừng bài |
| `--success` | `#15803D`; nền `#F0FDF4` | Bình thường, đã lưu, đang diễn ra |
| Bo góc | 8 px (nhỏ), 10 px (nút), 12 px (ô đáp án, thẻ nhỏ), 16 px (thẻ lớn, hộp thoại), 999 px (chip) | |
| Chữ | **Be Vietnam Pro** 400/500/600/700 (tự host bằng `@fontsource/be-vietnam-pro`) | Câu hỏi 17–18 px, đáp án 16 px, chữ thường 14 px, phụ 12–13 px, tiêu đề trang 20 px; đồng hồ dùng `font-variant-numeric: tabular-nums` |

### 10.3 Điều hướng

- **Người dạy và quản trị (máy tính):** thanh bên trái (rộng ~220 px): tên hệ thống, rồi Trang chủ, Lớp học, Ngân hàng câu hỏi, Trợ lý AI, Đề thi, Ca thi, Báo cáo (quản trị thêm Người dùng, Học vụ, Hệ thống). Thanh đầu trang: breadcrumb, **bộ chọn kì học** ("Học kì 1 · 2026–2027"), chuông thông báo (chấm màu chính khi có mục chưa đọc), nút tài khoản. Màn hình hẹp: thanh bên thu thành biểu tượng hoặc ngăn kéo.
- **Người dạy trên điện thoại:** thanh đầu gọn + ngăn kéo điều hướng; riêng trang giám sát có thanh dưới (mục 10.8).
- **Người học trên điện thoại:** thanh tab dưới cùng: Lịch thi, Lớp, Kết quả, Tài khoản. Trên máy tính: thanh ngang phía trên.
- **Vào thi:** từ H3 sang H4 là vào chế độ thi; chỉ rời chế độ thi khi nộp bài, hết giờ hoặc bị dừng ở lần vi phạm thứ 4.
- **Hai luồng gặp nhau 3 lần:** ca thi lên lịch ở G7 hiện ra ở H1 khi tới giờ giao; khi thi, sự kiện từ H4 lên ngay G8; điểm công bố ở G9 hiện ra ở H5.

- Khi tiếp tục bài trên thiết bị mới, màn hình chuẩn bị giải thích ảnh hưởng trước khi người học bấm **Làm tiếp**. Trang làm bài cũ chuyển sang thông báo kết thúc phiên.
- Nếu ca yêu cầu toàn màn hình, hộp thoại ở giữa thay toàn bộ phần câu hỏi cho tới khi trình duyệt xác nhận. Đồng hồ vẫn chạy. Giao diện lưu trữ lớp và đề có bộ lọc **Đã lưu trữ** và nút **Khôi phục**.

### 10.4 Danh sách màn hình và đường dẫn

| Mã | Màn hình | Đường dẫn | Nội dung chính | Thiết bị chính |
|---|---|---|---|---|
| C1 | Đăng nhập, đăng ký | `/`, `/dang-nhap`, `/dang-ky`, `/quen-mat-khau` | Các cách đăng nhập đang bật (Google lên đầu ở phổ thông); quên mật khẩu; nhập OTP/mã email | Cả hai |
| C2 | Tài khoản | `/tai-khoan` | Hồ sơ, ngày sinh, liên kết Google/Microsoft, đổi mật khẩu, đồng ý giám sát (xem/rút), bật thông báo đẩy | Cả hai |
| — | Xác nhận của phụ huynh | `/dong-y/:token` | Trang công khai, nội dung đồng ý, họ tên, quan hệ, nút "Tôi đồng ý" | Cả hai |
| H1 | Lịch thi | `/lich-thi` | Ca thi đang mở, sắp tới, đã làm; lọc theo kì | Điện thoại |
| H2 | Lớp của tôi | `/lop` | Danh sách lớp; vào lớp bằng mã tham gia | Điện thoại |
| H3 | Chuẩn bị vào thi | `/ca-thi/:id/chuan-bi` | Quy định, thời lượng, số câu; kiểm tra camera và mạng; đồng ý giám sát (và trạng thái đồng ý của phụ huynh); nút Vào thi mở đúng giờ (đếm ngược tới giờ mở) | Cả hai |
| H4 | Làm bài | `/lam-bai/:attemptId` | Mục 10.5–10.7 | Cả hai |
| H5 | Kết quả và xem lại | `/ket-qua`, `/ket-qua/:attemptId` | Điểm, bài làm, đáp án theo chế độ xem lại; danh sách vi phạm có ảnh bằng chứng của chính mình | Cả hai |
| G1 | Tổng quan | `/gv` | Ca thi hôm nay, ca đang diễn ra (nút Giám sát), bản nháp chờ duyệt | Máy tính |
| G2 | Lớp học | `/gv/lop`, `/gv/lop/:id` | Danh sách lớp theo kì; thành viên; nhập Excel; thêm theo lớp gốc; mã tham gia | Máy tính |
| G3 | Ngân hàng câu hỏi | `/gv/cau-hoi` | Lọc theo môn, chương, độ khó, loại, nguồn; trình soạn 4 loại câu có xem trước | Máy tính |
| G4 | Nhập đề | `/gv/nhap-de`, `/gv/nhap-de/:draftId` | 3 bước: chọn cách nhập → xem trước → tạo đề | Máy tính |
| G5 | Trợ lý AI | `/gv/tro-ly-ai` | Trò chuyện bên trái; bản nháp bộ đề bên phải | Máy tính |
| G6 | Đề thi | `/gv/de-thi`, `/gv/de-thi/:id` | Danh sách đề; soạn đề bằng chọn câu hoặc rút ngẫu nhiên | Máy tính |
| G7 | Lên lịch ca thi | `/gv/ca-thi/moi`, `/gv/ca-thi/:id/sua` | Mục 10.9 | Máy tính |
| G8 | Giám sát trực tiếp | `/gv/ca-thi/:id/giam-sat` | Mục 10.8 | Máy tính và điện thoại |
| G9 | Kết quả và thống kê | `/gv/ca-thi/:id/ket-qua`, `/gv/bao-cao` | Bảng điểm, phân tích từng câu (tỷ lệ đúng), báo cáo vi phạm, xuất Excel; lọc năm học → kì → lớp | Máy tính |
| Q1 | Người dùng | `/qt/nguoi-dung` | Tài khoản, cấp quyền người dạy, nhập danh sách | Máy tính |
| Q2 | Học vụ và cấu hình trường | `/qt/hoc-vu` | Loại trường, tên trường; năm học, kì học, môn học | Máy tính |
| Q3 | Hệ thống | `/qt/he-thong` | Mặc định giám sát, nhà cung cấp AI và hạn mức, nhật ký | Máy tính |

### 10.5 Màn hình làm bài trên máy tính (H4)

Bố cục trang rộng (tối đa 1280 px, căn giữa), nền `--bg`:

- **Thanh trên cùng** (nền trắng, viền dưới): trái là tên ca thi đậm ("Kiểm tra giữa kì · Công nghệ phần mềm") và dòng phụ ("Lớp học phần nhóm 01 · 40 câu · Một lần làm"); rồi biểu tượng tích xanh + "Đã lưu lúc 10:32"; chip **"Cảnh báo x/3"** (màu theo mức, có biểu tượng khiên); khối đồng hồ nền primary-soft: "Còn lại" + **32:15** (22 px đậm); nút **Nộp bài** (màu chính, cao 44 px).
- **Thông báo nổi mức 1** xuất hiện giữa phía trên nội dung, nền `#0F172A` chữ trắng, biểu tượng thông tin: "Bạn vừa rời trang thi. Đây là nhắc nhở 1/3." Tự ẩn sau 5 giây.
- **Cột trái (thẻ câu hỏi, chiếm phần lớn):** "Câu 3 / 40", chip loại câu và điểm ("Một đáp án · 0,25 điểm"), nút "Đánh dấu xem lại" (biểu tượng cờ) ở bên phải. Nội dung câu 18 px. Các thẻ đáp án cao ≥ 56 px, viền `--border-strong`, bo 12 px, gồm ô chọn + chữ cái "A." + nội dung; thẻ đang chọn viền 2 px màu chính, nền primary-soft, chữ đậm hơn. Dưới cùng: "Câu trước" và "Câu sau".
- **Cột phải (~300 px):**
  - Thẻ **Bảng câu hỏi**: tiêu đề + "13/40 đã làm"; lưới 5 cột các nút số câu (cao 36 px): đã làm = nền màu chính chữ trắng; chưa làm = nền trắng viền xám; đánh dấu xem lại = viền 3 px vàng `#D97706`; đang xem = viền 3 px `#0F172A`. Chú thích 4 trạng thái bên dưới.
  - Thẻ **Camera**: tiêu đề + trạng thái ("Thấy 1 khuôn mặt" màu xanh lá); khung xem camera tỉ lệ 16:9 bo 12 px; dòng "Hình chỉ được xử lý trên máy này; hệ thống chỉ lưu ảnh khi có vi phạm."; trạng thái mạng "Kết nối ổn định".
- Màn hình hẹp hơn 900 px: cột phải xuống dưới thẻ câu hỏi.
- **Một câu mỗi trang** (đã chốt): chữ to, lưu đáp án theo từng câu, nhảy tới câu bất kỳ qua bảng câu hỏi. Phím tắt máy tính: ←/→ chuyển câu, 1–4 hoặc A–D chọn đáp án.

### 10.6 Màn hình làm bài trên điện thoại (H4, khung 390 × 844 tham chiếu, chạy từ 360 px)

- **Thanh trên** chỉ một hàng: khối đồng hồ ("Còn lại" + 18 px đậm), "Đã lưu" (tích xanh), chip "Cảnh báo x/3" sát phải. **Không có nút Nộp bài ở thanh trên.** Ngay dưới là thanh tiến độ 4 px (phần đã làm màu chính).
- **Vùng câu hỏi** cuộn được: "Câu 4" + chip "Nhiều đáp án" + nút cờ chỉ biểu tượng (44 × 44, `aria-label="Đánh dấu xem lại câu 4"`); nội dung 17 px; với nhiều đáp án có dòng "Chọn tất cả đáp án đúng"; thẻ đáp án dùng ô đánh dấu, dòng chữ dài xuống hàng. Cuối vùng: chấm xanh + "Camera đang bật · thấy 1 khuôn mặt · ảnh chỉ lưu khi có vi phạm" (hoặc "Camera tắt" khi không dùng).
- **Thanh dưới:** nút "Câu trước" (48 × 48, chỉ biểu tượng), nút giữa rộng "Câu 4/40 · Bảng câu hỏi" (biểu tượng lưới), nút "Câu sau" (48 × 48, nền màu chính).
- **Bảng câu hỏi** mở từ dưới lên (bottom sheet) khi bấm nút giữa: tay nắm, tiêu đề "Bảng câu hỏi" + "Đã làm 13/40 · đánh dấu 2 câu", nút đóng; lưới **6 cột** nút số câu cao 44 px (cùng quy ước màu như máy tính); chú thích; ngăn cách; nút **Nộp bài** to (cao 48 px) và dòng "Bạn sẽ được hỏi lại một lần trước khi bài được nộp." Đây là **chỗ duy nhất nộp bài trên điện thoại**, để khó bấm nhầm.

**Cách hiện từng loại câu**

| Loại câu | Máy tính | Điện thoại |
|---|---|---|
| Một đáp án | Thẻ lựa chọn có ô tròn; bấm vào đâu trên thẻ cũng chọn | Như máy tính |
| Nhiều đáp án | Thẻ có ô đánh dấu, dòng nhắc "Chọn tất cả đáp án đúng" | Như máy tính |
| Kéo thả | Kéo thẻ vào chỗ trống hoặc kéo để sắp xếp (dnd-kit) | Thêm cách **chạm chọn thẻ rồi chạm chỗ đặt**; sắp xếp có nút lên/xuống |
| Nối cặp | Hai cột, chọn mục bên phải cho từng mục bên trái | Mỗi mục bên trái một danh sách chọn (`select`) |

**Trạng thái khác**
- **Nộp bài:** hộp xác nhận nêu số câu chưa làm và số câu đánh dấu xem lại; nút "Nộp bài" và "Làm tiếp".
- **Hết giờ:** đồng hồ đổi sang màu vàng khi còn 5 phút (và thông báo nổi "Còn 5 phút"); hết giờ mà chưa nộp thì tự nộp và hiện "Hết giờ, bài đã được nộp tự động".
- **Mất mạng:** dải thông báo ở đầu trang "Mất kết nối, đáp án vẫn được lưu trên máy"; đồng hồ vẫn chạy; có mạng lại tự gửi và ẩn dải.
- **Trạng thái lưu:** dòng nhỏ "Đã lưu lúc hh:mm" cạnh đồng hồ; khi đang gửi hiện "Đang lưu…".

### 10.7 Bốn mức vi phạm trên giao diện người học

Chip "Cảnh báo x/3" trên thanh trên đổi màu theo mức hiện tại: 0 = xám nhạt; 1 = trung tính (nền `#F1F5F9`, viền `#94A3B8`); 2 = vàng (nền `#FFFBEB`, viền `#D97706`, chữ `#92400E`); 3 = đỏ (nền `#FEF2F2`, viền `#DC2626`, chữ `#991B1B`).

| Mức | Thành phần | Nội dung mẫu | Chặn làm bài |
|---|---|---|---|
| 1. Nhắc nhở | Thông báo nổi nhỏ ở đầu trang, tự ẩn sau 5 giây | "Bạn vừa rời trang thi. Đây là nhắc nhở 1/3." | Không |
| 2. Cảnh báo | Hộp thoại giữa màn hình trên lớp phủ tối 50%; viền trên 4 px màu vàng; biểu tượng tam giác vàng; nhãn "Cảnh báo 2/3"; tiêu đề lý do ("Camera thấy nhiều hơn một người"); "Đây là vi phạm thứ 2 của bạn. Lần thứ 3 hệ thống sẽ báo đỏ, đến lần thứ 4 bài thi sẽ dừng và tự nộp phần đã làm."; khối vàng nhạt "Lúc 10:33 · đã lưu ảnh làm bằng chứng" + "Chỉ bạn và giảng viên xem được ảnh này."; **ảnh bằng chứng** (cao ~120 px); nút "Đã hiểu" (màu chính) | Đến khi bấm |
| 3. Báo đỏ | Hộp viền 2 px **đỏ** trên lớp phủ tối 55% (không đổi cả màn hình sang đỏ); biểu tượng tam giác đỏ; nhãn "Báo đỏ · Cảnh báo 3/3"; tiêu đề "Lần vi phạm tiếp theo sẽ dừng bài"; "Hệ thống vừa ghi nhận bạn rời trang thi. Đây là vi phạm thứ 3 của bạn. Nếu vi phạm thêm 1 lần, bài thi sẽ dừng và tự nộp phần đã làm."; khối đỏ nhạt "Lý do: chuyển sang ứng dụng khác" / "Lúc 10:41 · đã báo cho giảng viên"; ảnh nếu có; nút "Tôi đã hiểu, làm bài tiếp" (màu chính); dòng "Nếu đây là nhầm lẫn, giảng viên có thể gỡ vi phạm này." | Đến khi bấm |
| 4. Dừng thi | Trang kết thúc thay cho màn hình làm bài: biểu tượng bát giác đỏ; "Bài thi đã dừng"; "Bạn vi phạm lần thứ 4 lúc 10:36 nên hệ thống đã dừng bài và tự nộp phần bạn đã làm."; thẻ Đã nộp lúc / Số câu đã làm / Điểm (hiện theo chế độ xem lại, mặc định "Hiện sau khi ca thi kết thúc"); thẻ "Các lần vi phạm" (giờ, lý do, chip mức: Nhắc nhở, Cảnh báo, Báo đỏ, Dừng bài; liên kết "Xem ảnh" nếu có); hộp thông tin "Nếu có nhầm lẫn, hãy báo giảng viên…"; nút "Về trang chủ" | Có |

Tên gọi "giảng viên" trong các câu trên lấy từ bảng tên gọi (phổ thông hiện "giáo viên").

### 10.8 Trang giám sát của người dạy (G8)

**Máy tính** (trang rộng, thanh bên + thanh đầu như mục 10.3):
- **Đầu trang:** chấm xanh + "Ca thi đang diễn ra · giám sát trực tiếp"; tiêu đề ca thi; dòng "Mở 10:00 · Hạn vào thi 10:45 · 60 phút mỗi bài, vào muộn vẫn đủ giờ · Bây giờ 10:42"; nút bật/tắt "Âm báo đỏ" (`aria-pressed`); nút bật thông báo đẩy.
- **Năm ô tổng hợp:** Đang làm, Đã nộp, Chưa vào (kèm hạn vào thi), Bị dừng (số màu đỏ), **Cần chú ý** (nền vàng nhạt) = số đang ở báo đỏ, cảnh báo hoặc mất kết nối.
- **Cột trái – Người học:** tiêu đề "Người học · rủi ro cao xếp trước"; nhóm nút lọc (Tất cả, Cần chú ý, Bị dừng, Đã nộp, có số đếm); ô tìm theo tên/mã; **lưới thẻ người học** (`repeat(auto-fill, minmax(200px, 1fr))`) xếp theo rủi ro: bị dừng → báo đỏ → cảnh báo → mất kết nối → nhắc nhở → bình thường → đã nộp. Mỗi thẻ là một nút: ảnh chữ viết tắt tên (2 chữ cái đầu và cuối), họ tên, mã + thiết bị (Máy tính/Điện thoại), chip trạng thái, thanh tiến độ + "18/40". Kiểu theo trạng thái:
  - Bị dừng: viền đỏ nhạt, chip nền `#991B1B` chữ trắng "Bị dừng · 4 vi phạm".
  - Báo đỏ: nền `#FEF2F2`, viền 2 px `#DC2626`, chip đỏ chữ trắng "Báo đỏ 3/3".
  - Cảnh báo: nền `#FFFBEB`, viền `#D97706`, chip vàng "Cảnh báo 2/3".
  - Mất kết nối: viền nét đứt xám, chip "Mất kết nối 2 phút".
  - Nhắc nhở: chip xám "Nhắc nhở 1/3". Bình thường: chip xanh lá "Bình thường". Đã nộp: nền xám nhạt, chip xanh dương "Đã nộp 10:38".
  - Chưa có đồng ý camera: thêm nhãn nhỏ "Camera tắt".
  - Thẻ đang chọn có vòng 2 px đen bên ngoài.
  - Cuối lưới: nút "Xem thêm N người học" (hoặc cuộn ảo khi lớp lớn).
- **Cột phải (~400 px):**
  - **Ngăn chi tiết** của người được chọn: ảnh chữ viết tắt, họ tên, "mã · thiết bị · vào thi 10:05", "Đã làm 18/40 · còn 23 phút", chip mức. "Nhật ký vi phạm" dạng dòng thời gian mới nhất ở trên: giờ, chấm màu theo mức, tên hành vi và thời lượng ("Rời trang thi 12 giây"), mức ("Báo đỏ · đã hiện ô cảnh báo đỏ"), **ảnh bằng chứng** thu nhỏ (bấm phóng to), nút **"Gỡ"** cho từng vi phạm (hộp xác nhận, nhập lý do tùy chọn). Nút **Cộng thêm phút** (chọn 5/10/15 hoặc nhập) và **Mở lại bài** (chỉ bật khi bài đã bị dừng). Dòng "Gỡ một vi phạm thì bộ đếm giảm 1. Nút Mở lại bài chỉ dùng được khi bài đã bị dừng."
  - **Sự kiện mới:** danh sách tự cập nhật, mới nhất ở trên (giờ, chấm màu, **tên người học** đậm + mô tả: "rời trang thi, chuyển sang báo đỏ 3/3", "đã nộp bài", "mất kết nối, các câu đã lưu vẫn còn"); bấm để mở người đó.
- **Báo đỏ:** thẻ chuyển đỏ, phát âm báo ngắn (nếu bật), gửi thông báo đẩy.

**Điện thoại** (giám sát đầy đủ, đã chốt):
- Thông báo đẩy (hoặc thông báo trong web khi đang mở) dạng thẻ ở đầu màn hình, viền trái đỏ: "Báo đỏ · Trần Thị Bình" / "Rời trang thi lúc 10:41, vi phạm 3/3. Chạm để xem."
- Đầu trang: "Đang diễn ra · 10:42", tên ca thi.
- 4 ô tổng hợp nhỏ (Đang làm, Đã nộp, Bị dừng, Chú ý).
- **Danh sách một cột** người học xếp theo rủi ro: ảnh chữ viết tắt, tên, "18/40 câu · Điện thoại", chip trạng thái; cùng quy ước màu như máy tính. Bấm một người → **ngăn chi tiết mở toàn màn hình** với đủ nhật ký, ảnh, Gỡ, Cộng thêm phút, Mở lại bài.
- Thanh dưới 3 mục: Người học, Sự kiện, Âm báo (bật/tắt).

### 10.9 Nhập đề, trợ lý AI và lên lịch

- **Nhập đề (G4)** đi 3 bước có thanh bước: (1) chọn cách nhập: dán văn bản (ô soạn lớn có mẫu ví dụ), tải Word, tải Excel (nút tải file mẫu); chọn môn; (2) **xem trước chia đôi**: trái là văn bản gốc có số dòng, dòng lỗi tô đỏ nhạt kèm thông điệp; phải là các câu đã tách, mỗi câu một thẻ sửa được (đổi đáp án đúng, điểm, chương, độ khó, khóa vị trí), thanh trên ghi "38 câu hợp lệ · 2 câu lỗi"; (3) nút **Tạo đề** chỉ bật khi không còn lỗi; sau đó gợi ý "Lên lịch ca thi".
- **Trợ lý AI (G5):** trò chuyện bên trái (chữ hiện dần), ô nhập + mẫu nhanh ("Soạn 10 câu một đáp án về kiểm thử phần mềm, mức trung bình"); bên phải là **bản nháp bộ đề** cập nhật mỗi khi AI trả về, mỗi câu một thẻ có nút "Tạo lại câu này", "Xóa", sửa tay; nút "Tạo đề". Bản nháp được lưu ngay khi AI trả về và mỗi lần sửa, xóa hay tạo lại một thẻ, nên không có nút "Lưu bản nháp" riêng; thay vào đó có dòng "Mọi thay đổi trên thẻ được lưu ngay vào bản nháp" và liên kết mở bản nháp ở G4 (US-47). Hiện "Đã dùng 12/50 lượt hôm nay". Ghi chú về việc đề rời máy chủ khi gửi cho AI.
- **Lên lịch ca thi (G7):** chọn một hay nhiều lớp (mỗi lớp thành một ca); ngày giờ giao (để trống = giao ngay), giờ mở, giờ đóng, thời lượng; **cách tính khi vào muộn** (mặc định "Vẫn đủ thời lượng", tùy chọn "Cắt theo giờ đóng"); số lần làm; xáo trộn câu/đáp án; chế độ xem lại; thiết bị (cả hai / chỉ máy tính); giám sát (bật/tắt, camera, loại vi phạm được tính, toàn màn hình). Phía dưới có **dải thời gian xem trước**: giờ giao, giờ mở, giờ đóng và lúc bài cuối cùng phải nộp. Biểu mẫu chia nhóm có tiêu đề và điền sẵn mặc định, để lên lịch thường chỉ cần chọn lớp và giờ. Kiểm tra ràng buộc giờ ngay khi nhập.
  - **Mã 11 · Phát hiện điện thoại trong khung hình** xuất hiện trong danh sách loại vi phạm ở G7 và phần mặc định giám sát của quản trị viên. Khi camera tắt, ô này bị khóa. Chọn mã 11 sẽ bật cả nhận diện lẫn tính vi phạm. Nếu chỉ bật nhận diện, giám thị có thể xem lại sự kiện mà số cảnh báo không tăng. Tắt nhận diện sẽ bỏ chọn mã 11.

---

## Phụ lục A. Cài đặt token trong mã

Token khai báo một lần thành biến CSS trong `client/src/index.css` (khối `:root`), rồi đưa vào Tailwind bằng `@theme inline`. Màn hình **không viết mã màu trực tiếp**; chỉ dùng các lớp tiện ích dưới đây. Lớp `.dark` trên thẻ `html` đổi bảng màu cho cả trang và các hộp thoại.

| Token (mục 10.2) | Biến CSS | Lớp Tailwind thường dùng |
|---|---|---|
| `--primary` | `--primary` | `bg-primary`, `text-primary`, `border-primary` |
| `--primary-hover` | `--primary-hover` | `hover:bg-primary-hover` |
| `--primary-soft` | `--primary-soft` | `bg-primary-soft` |
| `--primary-strong-text` | `--primary-strong-text` | `text-primary-strong` |
| `--bg` | `--bg` | `bg-background` |
| `--surface` | `--surface` | `bg-surface` (thẻ, thanh đầu trang) |
| `--text` | `--text` | `text-foreground` |
| `--text-secondary` | `--text-secondary` | `text-subtle` |
| `--text-muted` | `--text-muted` | `text-muted-foreground` |
| `--border` | `--border` | `border-border` |
| `--border-strong` | `--border-strong` | `border-border-strong` |
| `--neutral-chip` | `--neutral-chip-bg`, `--neutral-chip-text`, `--neutral-chip-border` | `bg-chip`, `text-chip-foreground`, `border-chip-border` |
| `--warning` | `--warning`, `--warning-bg`, `--warning-text`, `--warning-border` | `text-warning`, `bg-warning-soft`, `text-warning-foreground`, `border-warning-border` |
| `--danger` | `--danger`, `--danger-bg`, `--danger-text`, `--danger-border` | `text-danger`, `bg-danger-soft`, `text-danger-foreground`, `border-danger-border` |
| `--success` | `--success`, `--success-bg` | `text-success`, `bg-success-soft` |
| Bo góc 8 / 10 / 12 / 16 / 999 px | `--radius-sm`, `-md`, `-lg`, `-xl` | `rounded-sm`, `rounded-md` (nút), `rounded-lg` (ô đáp án, thẻ nhỏ), `rounded-xl` (thẻ lớn, hộp thoại), `rounded-full` (chip) |
| Chữ Be Vietnam Pro 400/500/600/700 | `--font-sans` | mặc định cho cả trang; tự host bằng `@fontsource/be-vietnam-pro` |

Cỡ chữ: chữ thường 14 px là mặc định của `body` (`text-sm`); đáp án `text-base` (16 px); câu hỏi `text-[17px]` trên điện thoại và `text-lg` (18 px) trên máy tính; tiêu đề trang `text-xl` (20 px); chữ phụ `text-xs` hoặc `text-[13px]`; đồng hồ thêm `tabular-nums`.

Quy ước thành phần:

- **Nút** (`client/src/components/ui/button.tsx`): cao mặc định 44 px (`h-11`), cỡ `sm` 36 px chỉ dùng trong bảng dày đặc trên máy tính, cỡ `lg` 48 px; biến thể `default` (màu chính), `outline` (nút phụ, viền `--border-strong`), `secondary`, `ghost`, `link`. **Không có biến thể màu đỏ** vì nút thường không bao giờ màu đỏ.
- **Thành phần shadcn/ui** nằm trong `client/src/components/ui/` (style `radix-vega`); thêm bằng `npx shadcn@latest add <tên>`, sau đó chỉnh theo token ở trên và đổi chữ tiếng Anh thành tiếng Việt.
- **Biểu tượng** dùng `lucide-react`, có `aria-hidden="true"` khi chỉ để trang trí; nút chỉ có biểu tượng phải có `aria-label`.
- **Tên hệ thống** hiển thị bằng thành phần `SystemName` (logo kèm chữ Quizz AI màu chính).
- **Tên gọi theo loại trường** lấy từ `client/src/lib/terms.ts` qua hook `useTerms()`.
- **Bảng màn hình và đường dẫn** (mục 10.4) nằm trong `client/src/app/screens.ts`; bộ định tuyến sinh từ bảng này.

