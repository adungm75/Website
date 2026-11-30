# ADR 0017: Adapter AI, schema đầu ra và hạn mức lượt

- Ngày: 01/12/2026
- Trạng thái: đã chốt
- Liên quan: HD mục 8.12, 7.1, 7.2; US-46, US-47, US-48

## Bối cảnh

Trợ lý AI chỉ dành cho người dạy: trò chuyện và soạn bộ đề nháp. Có bốn nhà cung cấp: Groq (chính), OpenRouter (dự phòng), Ollama (chạy tại trường) và Mock (không khóa, không gọi mạng). Ba nhà thật đều dùng API kiểu `/v1/chat/completions` của OpenAI. Đầu ra phải theo JSON schema ở chế độ `strict`, và máy chủ luôn kiểm tra lại bằng Zod cùng quy tắc mục 7.2. Mỗi người dạy có hạn mức `AI_DAILY_LIMIT_PER_TEACHER` lượt mỗi ngày, đếm qua `PHIEN_AI`.

## Quyết định

- **Adapter:** interface `AiProvider` có `chat` (trả chữ dần qua async iterator) và `generateJson` (một câu trả lời, không streaming, vì Groq không cho streaming khi có schema). Lớp cơ sở `OpenAiCompatibleProvider` lo phần gọi API, đọc SSE, quá thời gian (`AI_TIMEOUT_MS`) và phân loại lỗi. `GroqProvider`, `OpenRouterProvider` (thêm `provider.require_parameters`) và `OllamaProvider` kế thừa lớp này. `MockProvider` trả bộ đề mẫu cố định.
- **Chuyển dự phòng:** `FallbackProvider` bọc nhà chính và nhà dự phòng. Chỉ chuyển sang nhà dự phòng khi nhà chính không trả lời được: 429, 5xx, quá thời gian hoặc mất kết nối (`AiUnavailableError`). Nhà chính từ chối yêu cầu (4xx khác) thì không chuyển. Với trò chuyện, chỉ chuyển trước khi chữ đầu tiên hiện, để người dạy không thấy hai câu trả lời trộn vào nhau.
- **Schema đầu ra phẳng:** chế độ `strict` buộc mọi trường bắt buộc và cấm trường lạ, nên không gửi thẳng union nhiều dạng của `QuestionDraft`. AI trả `{ questions: AiQuestion[] }` (`shared/ai.ts`), mỗi câu có đủ `kind, stem, options, right, correct, points, difficulty, chapter`. `AiQuestionMapper` đổi về `QuestionDraft`; mapper không sửa gì, câu sai vẫn để sai để quy tắc chung báo ra.
- **Thử lại:** đầu ra sai schema, sai quy tắc 7.2, không phải JSON, rỗng, hoặc bị nhà cung cấp trả 400 (cách Groq báo đầu ra trái schema) thì gửi lại một lần, kèm danh sách lỗi. Lần thứ hai vẫn sai thì trả 502 `AI_INVALID_OUTPUT` và không lưu gì. Nhà cung cấp không trả lời được (cả nhà dự phòng) thì trả 503 `AI_UNAVAILABLE`. Nhà cung cấp từ chối hẳn (401, 403, 404…: sai khóa, mô hình không dùng được) thì không thử lại và trả 503 `AI_REFUSED`, nhắc báo quản trị viên.
- **Quá thời gian:** `AI_TIMEOUT_MS` là thời gian im lặng tối đa: tính lại khi nhận được header và mỗi khi có thêm một đoạn chữ, nên câu trả lời dài vẫn chạy hết, còn nhà cung cấp ngừng gửi giữa chừng (kể cả khi đang gửi thân phản hồi) thì được coi là không trả lời được và chuyển sang nhà dự phòng.
- **Môn học** được kiểm tra trước khi tính lượt, nên gửi sai môn không mất lượt.
- **AI không ghi CSDL:** kết quả hợp lệ trở thành `BAN_NHAP` (nguồn `ai`, không có bản gốc) qua `DraftsService.fromAi`. Câu hỏi và đề chỉ được tạo khi người dạy bấm "Tạo đề" (US-45).
- **Hạn mức:** một lượt là một lần người dạy gửi (trò chuyện, soạn đề, chuẩn hóa), ghi thành một tin nhắn `role: user` trong `PHIEN_AI.tin_nhan`, kèm giờ lấy từ `Clock`. Số lượt đã dùng là số tin nhắn như vậy trong ngày theo lịch của trường (`dayIn` với múi giờ của trường), nên hạn mức tự tính lại từ 0 giờ. Việc kiểm tra và ghi lượt chạy trong giao dịch khóa dòng `nguoi_dung` của người dạy, nên nhiều yêu cầu cùng lúc không vượt được hạn mức. Lượt bị tính ngay khi gửi, kể cả khi AI trả lỗi.
- **Quyền riêng tư:** prompt chỉ có prompt hệ thống và đúng phần người dạy gõ (chủ đề, số câu, loại câu, độ khó, tài liệu dán). Không bao giờ có tên, mã hay bài làm của người học, cũng không có tên hay email của người dạy. Khóa API chỉ nằm trong header `Authorization`, không xuất hiện trong lỗi, log hay phản hồi. `GET /api/ai/usage` chỉ cho biết tên nhà cung cấp.
- **Cấu hình:** `AI_PROVIDER` hoặc `AI_FALLBACK_PROVIDER` là nhà thật mà thiếu khóa (Ollama thì thiếu tên mô hình) là lỗi cấu hình ngay khi khởi động, không đợi tới lần gọi đầu.

- **Chuẩn hóa (US-48):** chỉ cho bản nháp dán văn bản hoặc nhập từ Word còn mở. AI nhận văn bản gốc kèm danh sách lỗi và trả `{ text }` (JSON schema). Văn bản mới thay bản gốc và được đọc lại bằng `TextQuestionReader`, nên mọi kiểm tra như khi dán vẫn áp dụng; các sửa tay trên thẻ trước đó bị thay (giao diện nói rõ điều này). Ghi trong giao dịch khóa dòng bản nháp và chỉ khi bản gốc chưa đổi trong lúc AI làm việc. Không có AI thật thì `MockProvider` sửa vài lỗi thường gặp ("a/", "(b)", "Đáp án đúng là B", "ĐA: A"), nên nút vẫn dùng được khi demo.

## Hệ quả

- Hạn mức chỉ đọc các phiên AI đổi trong 26 giờ gần nhất, không cần thêm bảng đếm. Người dạy có rất nhiều phiên trong ngày thì phải đọc nhiều dòng hơn, chấp nhận được với 50 lượt/ngày.
- Quản trị viên chưa đổi được hạn mức trên giao diện (Q3, Bản 7); hiện đổi bằng biến môi trường.
- Chưa thử với khóa thật của Groq hay OpenRouter. Các test giả lập API theo đặc tả OpenAI.
