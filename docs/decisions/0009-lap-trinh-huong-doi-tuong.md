# ADR 0009: Lập trình hướng đối tượng ở phía máy chủ

- Ngày: 28/11/2026
- Trạng thái: Chấp nhận

## Bối cảnh

Môn học yêu cầu áp dụng lập trình hướng đối tượng. Đến hết US-15, các service và repository được viết theo kiểu hàm tạo đối tượng (`createXService(deps)` trả về một object). Kiểu này vẫn có interface và tiêm phụ thuộc, nhưng chưa có lớp, kế thừa interface hay đóng gói bằng thành viên `private` thể hiện rõ trong mã.

## Quyết định

1. **Phía máy chủ dùng lớp** cho mọi thành phần có trạng thái hoặc phụ thuộc:
   - **Repository:** interface `XRepository` và lớp `PrismaXRepository implements XRepository`.
   - **Service:** lớp `XService` nhận phụ thuộc qua constructor (`private readonly`). Module khác phụ thuộc vào kiểu của lớp đó, hoặc vào một phần của nó (`Pick<AuthService, …>`).
   - **Adapter:** interface và các lớp cài đặt (`Mailer` với `SmtpMailer`, `LogMailer`; `SmsSender` với `LogSmsSender`; `SheetReader` với `XlsxSheetReader`). Hàm factory chọn lớp theo cấu hình.
   - **Thành phần trong bộ nhớ:** `InMemoryAttemptLimiter`, `InMemorySignUpClaims`.
   - **Strategy:** `JoinCodeGenerator` với `RandomJoinCodeGenerator`; ở Bản 3 là `GradingStrategy` cho từng loại câu.
   - **Các bản sau** theo bảng mẫu ở `docs/design.md` mục 3: máy trạng thái vi phạm (State), `AiProvider` và `QuestionReader` (Adapter).
   - **Đồng hồ:** `SystemClock` và `FakeClock` cùng `implements Clock`.
   - Các phương thức nội bộ là `private`. Hàm thuần không có trạng thái (đổi DTO, kiểm tra khoảng ngày, đọc ô Excel) giữ ở cấp module.
2. **Vẫn dùng hàm** ở những chỗ mà lớp không thêm được gì, theo đúng cách thư viện được thiết kế:
   - router và middleware của Express (khai báo đường dẫn, xử lý lỗi);
   - cấu hình Socket.IO (`createSocketServer`);
   - cấu hình Better Auth (`createAuth`);
   - logger và client Prisma (đối tượng do thư viện tạo);
   - `createApp`, `buildContainer` (nơi lắp ráp).
3. **Giao diện React dùng component dạng hàm và hook.** Component dạng lớp đã lỗi thời trong React hiện nay, và không dùng được với hook (React Query, React Router). Phía giao diện vẫn có lớp ở chỗ phù hợp, ví dụ `ApiError extends Error`.
4. **Sơ đồ lớp** của các lớp đã cài đặt nằm ở `docs/design.md` mục 3.1 và được cập nhật mỗi khi thêm lớp.

## Hệ quả

- Hành vi không đổi: toàn bộ test đạt trước và sau khi chuyển (sau khi chuyển: 414 unit, 66 E2E).
- Một thay đổi có chủ ý đi kèm: ở `AuthGateway.handle`, việc đọc trạng thái tài khoản (`isUnowned`) chuyển lên trước `limiter.check()`. Thứ tự cũ có một `await` giữa bước kiểm tra và bước giữ chỗ, nên nhiều lần đoán mã song song ở `/email-otp/verify-email` cùng lọt qua. Test ở `abuse-limits.test.ts` khóa hành vi này: test đỏ với thứ tự cũ (đã thử), xanh với thứ tự mới.
- Phương thức truyền đi như hàm gọi lại (`auth.authenticate` cho `Authz`) được khai báo bằng hàm mũi tên, để `this` không bị mất.
- Từ US-16 trở đi, mã mới viết theo quy ước này ngay từ đầu.
