# Thiết kế hệ thống

Tài liệu môn học: thiết kế kiến trúc, mô hình hóa (use case, hoạt động, tuần tự, lớp, trạng thái, ERD). Nguồn: `HUONG_DAN_XAY_DUNG.md` (viết tắt **HD**). Sơ đồ viết bằng Mermaid. Các quyết định riêng lẻ nằm trong `docs/decisions/`.

## 1. Kiến trúc tổng thể

Kiểu kiến trúc: **client–server phân tầng**, một tiến trình máy chủ, một CSDL. Trình duyệt luôn gọi cùng nguồn gốc (same origin): khi phát triển Vite chuyển tiếp `/api` và `/socket.io` sang máy chủ, khi triển khai Caddy làm việc đó. Nhờ vậy cookie phiên luôn same-site và không cần CORS.

```mermaid
flowchart LR
  subgraph TrinhDuyet["Trình duyệt (máy tính, điện thoại)"]
    SPA["React SPA<br/>(client/)"]
    WK["Web Worker<br/>MediaPipe"]
    SWK["Service worker<br/>(thông báo đẩy)"]
  end

  subgraph MayChu["Máy chủ Node.js (server/)"]
    RT["Routes<br/>(Express, kiểm tra Zod, phân quyền)"]
    SV["Services<br/>(nghiệp vụ, Clock)"]
    RP["Repositories<br/>(Prisma)"]
    IO["Socket.IO<br/>(phòng theo ca thi, bài thi)"]
    SC["Scheduler<br/>(vòng lặp 30 giây)"]
    RT --> SV --> RP
    IO --> SV
    SC --> SV
  end

  DB[("MySQL 8")]
  UP[("uploads/<br/>ảnh vi phạm")]
  EXT["Dịch vụ ngoài qua Adapter:<br/>Google, Microsoft, SMTP, SMS,<br/>Groq, OpenRouter, Ollama, Web Push"]

  SPA -- "REST /api" --> RT
  SPA <-- "Socket.IO" --> IO
  WK -- "sự kiện 01–03" --> SPA
  RP --> DB
  SV --> UP
  SV --> EXT
  EXT -. "thông báo đẩy" .-> SWK
```

| Tầng | Trách nhiệm | Không được làm |
|---|---|---|
| Route (`*.routes.ts`) | Nhận yêu cầu, kiểm tra đầu vào bằng Zod, kiểm tra vai trò và quyền sở hữu, gọi service, trả JSON | Chứa nghiệp vụ; gọi Prisma |
| Service (`*.service.ts`) | Nghiệp vụ; lấy giờ qua `Clock`; gọi service của module khác | Đọc thẳng bảng của module khác; dùng `Date.now()` |
| Repository (`*.repository.ts`) | Truy vấn Prisma cho các bảng của chính module | Chứa quy tắc nghiệp vụ |
| Hàm thuần | Chấm điểm, xáo trộn, máy trạng thái vi phạm, trạng thái ca thi, hạn nộp, bộ tách đề | Truy cập CSDL, mạng, đồng hồ |

Dây nối repository → service nằm ở một chỗ duy nhất: `server/src/container.ts` (composition root). Test API dùng đúng container này với CSDL test và `FakeClock`.

## 2. Phân rã module

Nguyên tắc khối nguyên: mỗi module sở hữu bảng của mình và lộ ra một service; module khác chỉ gọi qua service đó.

Mã phía máy chủ viết theo hướng đối tượng (ADR 0009):
- Mỗi service, repository, adapter là một lớp.
- Repository và adapter `implements` một interface; service nhận phụ thuộc qua constructor.
- Mọi đối tượng được tạo và nối với nhau ở `server/src/container.ts`.

### 2.1 Máy chủ (`server/src/`)

| Module | Bảng sở hữu | Trách nhiệm | Bản |
|---|---|---|---|
| `common` | — | Lỗi (`AppError`), middleware lỗi, biến môi trường, logger, `Clock`, kết nối Prisma, phân quyền | 0 |
| `system` | — | `/api/health`, `/api/time` | 0 |
| `realtime` | — | Khởi tạo Socket.IO, xác thực khi bắt tay, phòng | 0, 3, 4 |
| `auth` | NGUOI_DUNG, TAI_KHOAN_LIEN_KET, PHIEN_DANG_NHAP, MA_XAC_MINH | Better Auth, vai trò, `/api/me`, `/api/config`, quản trị người dùng | 1 |
| `academic` | CAU_HINH_TRUONG, NAM_HOC, HOC_KY, MON_HOC | Cấu hình trường, năm học, kì học, môn học | 2 |
| `classes` | LOP_HOC, THANH_VIEN_LOP | Lớp, mã tham gia, thành viên, nhập danh sách Excel, thêm theo lớp gốc | 2 |
| `questions` | CAU_HOI | Ngân hàng câu hỏi: lọc, soạn 4 loại câu, cảnh báo trùng, xóa mềm có ghi `NHAT_KY` | 2 |
| `exams` | DE_THI, DE_THI_CAU_HOI, CA_THI | Đề thi, ca thi, `getSessionState`, lịch | 2, 3 |
| `attempts` | BAI_THI, TRA_LOI | Vào thi, tự lưu, nộp, chấm (`grading/`), xáo trộn, kết quả | 3 |
| `scheduler` | — | Vòng lặp 30 giây: thông báo giao/sắp mở, tự nộp, dọn ảnh | 3, 5 |
| `notify` | THONG_BAO, DANG_KY_DAY | Thông báo trong web, email, SMS, Web Push (đều qua Adapter) | 3, 4 |
| `proctoring` | VI_PHAM | Máy trạng thái vi phạm, bằng chứng, gỡ/mở lại/cộng phút | 4, 5 |
| `settings` | CAU_HINH_GIAM_SAT (đọc NHAT_KY) | Q3: mặc định giám sát của ca mới, nhà cung cấp AI và hạn mức, xem nhật ký có lọc (ADR 0018) | 7 |
| `consent` | DONG_Y | Đồng ý giám sát của người học (và của phụ huynh), rút lại | 5 |
| `imports` | BAN_NHAP | Bộ đọc đề (dán, Word, Excel, CSV), file mẫu Excel, bản nháp, tạo đề từ bản nháp | 6 |
| `ai` | PHIEN_AI | Adapter nhà cung cấp AI, trò chuyện, sinh bộ đề, hạn mức | 6 |
| `audit` (trong `common`) | NHAT_KY | Ghi và đọc nhật ký | 2 |
| `reports` | — | G9: bảng điểm, tỷ lệ đúng từng câu, báo cáo vi phạm, xuất Excel, báo cáo theo kì/lớp. Không đọc bảng nào trực tiếp: lấy bài làm qua `AttemptsService`, vi phạm qua `MonitorService` | 7 |

### 2.2 Gói dùng chung (`packages/shared/`)

Schema Zod, kiểu dữ liệu và hằng số dùng cho cả hai phía: hợp đồng API, loại trường, vai trò, `question.schema.ts` (một schema cho soạn tay, nhập đề và đầu ra AI). Gói xuất thẳng mã TypeScript, không có bước build riêng.

### 2.3 Giao diện (`client/src/`)

| Thư mục | Nội dung |
|---|---|
| `app/` | Bộ định tuyến sinh từ bảng màn hình `screens.ts`, layout (người dạy/quản trị, người học, chế độ thi, công khai), provider |
| `components/ui/` | Thành phần shadcn/ui đã chỉnh theo token |
| `features/` | `auth`, `academic`, `questions`, `import`, `ai`, `exams`, `attempt`, `proctoring`, `monitor`, `results`, `admin` |
| `lib/` | API client, socket, thời gian, bảng tên gọi theo loại trường |
| `workers/` | `proctoring.worker.ts` (MediaPipe) |

## 3. Mẫu thiết kế

| Mẫu | Dùng ở đâu | Lợi ích |
|---|---|---|
| Strategy | Chấm điểm theo từng loại câu (`server/src/attempts/grading/`) | Thêm loại câu không sửa mã chấm cũ |
| Factory | Tạo component hiển thị theo loại câu (client) | Trang làm bài không cần biết chi tiết từng loại |
| State | Vòng đời ca thi theo giờ, bài thi, 4 bước vi phạm | Chuyển trạng thái rõ, dễ test |
| Observer (pub/sub) | Sự kiện vi phạm đẩy qua Socket.IO tới trang giám sát | Tách nơi phát hiện khỏi nơi hiển thị |
| Adapter | Nhà cung cấp đăng nhập, AI, SMS, email, push, bộ đọc đề theo định dạng | Đổi dịch vụ ngoài không sửa nghiệp vụ |
| Repository | Truy cập CSDL | Dễ thay bằng dữ liệu giả khi test |

Thêm `Clock` tiêm vào service để test lịch ca thi bằng đồng hồ giả.

```mermaid
classDiagram
  class Clock {
    <<interface>>
    +now() Date
  }
  class SystemClock
  class FakeClock {
    +set(instant)
    +advance(ms)
  }
  Clock <|.. SystemClock
  Clock <|.. FakeClock

  class GradingStrategy {
    <<interface>>
    +share(answerKey, answer) Share
  }
  class Grader {
    +grade(question, answer, points) number
    +total(scores) number
  }
  Grader --> GradingStrategy : chọn theo loại câu
  class AttemptService {
    +start(session, learner, device)
    +saveAnswers(attemptId, answers)
    +submit(attemptId, method)
  }
  AttemptService --> Grader
  AttemptService --> PermutationBuilder : tạo hoan_vi khi vào thi
  AttemptService --> Clock

  class AiProvider {
    <<interface>>
    +chat(messages, options)
    +generateQuestions(request, jsonSchema)
  }
  class GroqProvider
  class OpenRouterProvider
  class OllamaProvider
  class MockProvider
  AiProvider <|.. GroqProvider
  AiProvider <|.. OpenRouterProvider
  AiProvider <|.. OllamaProvider
  AiProvider <|.. MockProvider

  class QuestionReader {
    <<interface>>
    +read(input) ReadResult
  }
  class TextQuestionReader
  class WordReader
  class ExcelReader
  QuestionReader <|.. TextQuestionReader
  QuestionReader <|.. WordReader
  QuestionReader <|.. ExcelReader
  WordReader --> TextQuestionReader : dùng lại bộ tách
```

### 3.1 Sơ đồ lớp phía máy chủ (đã cài đặt, Bản 0 đến Bản 2)

Sơ đồ ở trên gồm cả các lớp sẽ làm ở Bản 3 đến Bản 6. Sơ đồ dưới đây chỉ gồm các lớp đã có trong mã. Để sơ đồ dễ đọc, mỗi repository chỉ ghi vài phương thức tiêu biểu.

```mermaid
classDiagram
  direction LR

  class Clock {
    <<interface>>
    +now() Date
  }
  class SystemClock
  class FakeClock
  Clock <|.. SystemClock
  Clock <|.. FakeClock

  class SystemRepository {
    <<interface>>
    +ping()
  }
  class PrismaSystemRepository
  SystemRepository <|.. PrismaSystemRepository
  class SystemService {
    +health() HealthResponse
    +time() ServerTimeResponse
  }
  SystemService --> SystemRepository
  SystemService --> Clock

  class AuditLog {
    <<interface>>
    +record(entry, db)
  }
  class PrismaAuditLog
  AuditLog <|.. PrismaAuditLog

  class AcademicRepository {
    <<interface>>
    +findSchoolConfig()
    +listTerms()
    +createTerm(data)
  }
  class PrismaAcademicRepository
  AcademicRepository <|.. PrismaAcademicRepository
  class AcademicService {
    +getSchoolSettings()
    +updateSchool(actor, input)
    +createTerm(input)
    +assertTermOpen(termId)
  }
  AcademicService --> AcademicRepository
  AcademicService --> AuditLog

  class AuthRepository {
    <<interface>>
    +findUserByEmail(email)
    +setCredentialPassword(userId, hash)
    +createPendingLearner(data)
  }
  class PrismaAuthRepository
  AuthRepository <|.. PrismaAuthRepository
  class AttemptLimiter {
    <<interface>>
    +check(key) AttemptCheck
    +hold(key)
    +recordFailure(key)
    +reset(key)
  }
  class InMemoryAttemptLimiter
  AttemptLimiter <|.. InMemoryAttemptLimiter
  class SignUpClaims {
    <<interface>>
    +save(email, claim)
    +take(email) SignUpClaim[]
  }
  class InMemorySignUpClaims
  SignUpClaims <|.. InMemorySignUpClaims
  class AuthService {
    +authenticate(headers) SessionUser
    +getMe(user) Me
    +changeRole(actor, userId, role)
    +createPendingLearner(person)
  }
  AuthService --> AuthRepository
  AuthService --> AttemptLimiter
  AuthService --> AcademicService
  AuthService --> AuditLog
  class AuthGateway {
    +handle(request) Response
  }
  AuthGateway --> AuthRepository
  AuthGateway --> AttemptLimiter
  AuthGateway --> SignUpClaims
  class Authz {
    +requireAuth
    +requireRole(roles)
  }
  Authz ..> AuthService : authenticate

  class Mailer {
    <<interface>>
    +send(message)
  }
  class SmtpMailer
  class LogMailer
  Mailer <|.. SmtpMailer
  Mailer <|.. LogMailer
  class SmsSender {
    <<interface>>
    +send(message)
  }
  class LogSmsSender
  SmsSender <|.. LogSmsSender

  class ClassesRepository {
    <<interface>>
    +findById(id)
    +addMember(classId, learnerId, at) boolean
  }
  class PrismaClassesRepository
  ClassesRepository <|.. PrismaClassesRepository
  class JoinCodeGenerator {
    <<interface>>
    +next() string
  }
  class RandomJoinCodeGenerator
  JoinCodeGenerator <|.. RandomJoinCodeGenerator
  class SheetReader {
    <<interface>>
    +readFirstSheet(file) Cell[][]
  }
  class XlsxSheetReader {
    +readFirstSheet(file) Cell[][]
    +readSheet(file, preferred) Cell[][]
    +readCsv(file) Cell[][]
  }
  SheetReader <|.. XlsxSheetReader
  class WorkbookReader {
    <<interface>>
    +readSheet(file, preferred) Cell[][]
    +readCsv(file) Cell[][]
  }
  WorkbookReader <|.. XlsxSheetReader
  class RosterReader {
    +read(sheet) RosterReadResult
  }
  class ClassesService {
    +createClass(actor, input)
    +join(actor, code)
    +importMembers(actor, id, file)
    +addHomeClass(actor, id, homeClass)
  }
  ClassesService --> ClassesRepository
  ClassesService --> AcademicService
  ClassesService --> AuthService : tài khoản của danh sách lớp
  ClassesService --> AttemptLimiter
  ClassesService --> SheetReader
  ClassesService --> JoinCodeGenerator
  ClassesService ..> RosterReader : tạo mỗi lần nhập

  class QuestionReader~Source~ {
    <<interface>>
    +read(source) ReadResult
  }
  class SheetQuestionReader {
    +read(sheet) ReadResult
  }
  QuestionReader <|.. SheetQuestionReader
  class WordTextExtractor {
    <<interface>>
    +extract(file) string
  }
  class MammothWordExtractor
  WordTextExtractor <|.. MammothWordExtractor
  class QuestionTemplate {
    +build() Buffer
  }
  class ImportsService {
    +readFile(name, file) ImportFileResult
    +readText(text) ReadResult
    +templateFile() Buffer
  }
  ImportsService --> QuestionReader : TextQuestionReader, SheetQuestionReader
  ImportsService --> WordTextExtractor
  ImportsService --> WorkbookReader
  ImportsService --> QuestionTemplate

  class DraftsRepository {
    <<interface>>
    +create(data) DraftRow
    +findById(id, db) DraftRow
    +listOpen(createdById, limit) DraftRow[]
    +lock(id, db)
    +update(id, data, db)
  }
  class PrismaDraftsRepository
  DraftsRepository <|.. PrismaDraftsRepository
  class DraftsService {
    +fromText(actor, input) DraftDetail
    +fromFile(actor, input) DraftDetail
    +list(actor) DraftSummary[]
    +get(actor, id) DraftDetail
    +update(actor, id, input) DraftDetail
    +createExam(actor, id, input) CreatedExam
  }
  DraftsService --> DraftsRepository
  DraftsService --> ImportsService : đọc văn bản, file
  DraftsService --> QuestionsService : createMany, bankStems
  DraftsService --> ExamsService : createWithQuestions
  DraftsService --> QuestionValidator : kiểm tra lại sau khi sửa

  class AiProvider {
    <<interface>>
    +chat(messages, options) AsyncIterable~string~
    +generateJson(messages, schema) unknown
  }
  class OpenAiCompatibleProvider {
    <<abstract>>
    #extraBody() object
  }
  AiProvider <|.. OpenAiCompatibleProvider
  OpenAiCompatibleProvider <|-- GroqProvider
  OpenAiCompatibleProvider <|-- OpenRouterProvider
  OpenAiCompatibleProvider <|-- OllamaProvider
  AiProvider <|.. MockProvider
  class FallbackProvider
  AiProvider <|.. FallbackProvider
  FallbackProvider o-- AiProvider : nhà chính, nhà dự phòng
  class AiSessionsRepository {
    <<interface>>
    +findById(id, db) AiSessionRow
    +list(teacherId, limit) AiSessionRow[]
    +listSince(teacherId, since, db) AiSessionRow[]
    +create(data, db)
    +update(id, data, db)
    +lockTeacher(teacherId, db)
    +transaction(work)
  }
  class PrismaAiSessionsRepository
  AiSessionsRepository <|.. PrismaAiSessionsRepository
  class AiQuestionMapper {
    +toDraft(question) QuestionDraft
  }
  class AiService {
    +usage(actor) AiUsage
    +generate(actor, input) GeneratedDraft
    +regenerate(actor, draftId, input) GeneratedDraft
    +listSessions(actor) AiSessionSummary[]
    +createSession(actor) AiSessionDetail
    +getSession(actor, id) AiSessionDetail
    +chat(actor, sessionId, message, signal) pieces
    +normalize(actor, draftId) NormalizedDraft
  }
  AiService --> AiProvider
  AiService --> AiSessionsRepository : lượt trong ngày
  AiService --> AiQuestionMapper
  AiService --> QuestionValidator : kiểm tra đầu ra
  AiService --> DraftsService : fromAi
  AiService --> AcademicService : múi giờ của trường

  class QuestionsRepository {
    <<interface>>
    +list(filter)
    +stems(subjectId)
    +softDelete(id, at, db)
  }
  class PrismaQuestionsRepository
  QuestionsRepository <|.. PrismaQuestionsRepository
  class QuestionsService {
    +list(actor, filter)
    +create(actor, input)
    +update(actor, id, input)
    +delete(actor, id)
    +describe(actor, ids)
    +candidates(filter)
    +lockForExam(ids, db)
  }
  QuestionsService --> QuestionsRepository
  QuestionsService --> AuditLog
  QuestionsService --> Clock
  QuestionsService --> QuestionValidator : kiểm tra trùng
  class AnswerScrambler {
    +scramble(draft) QuestionDraft
  }
  class RandomSource {
    <<interface>>
    +int(max) number
  }
  class CryptoRandom
  class SeededRandom {
    +SeededRandom(seed)
  }
  RandomSource <|.. CryptoRandom
  RandomSource <|.. SeededRandom
  class LockedShuffle {
    +shuffle(list) list
  }
  LockedShuffle --> RandomSource
  AnswerScrambler --> LockedShuffle
  QuestionsService --> AnswerScrambler : trước khi lưu

  class GradingStrategy {
    <<interface>>
    +share(answerKey, answer) Share
  }
  class SingleChoiceGrading
  class MultipleChoiceGrading
  class FillBlankGrading
  class OrderingGrading
  class MatchingGrading
  GradingStrategy <|.. SingleChoiceGrading
  GradingStrategy <|.. MultipleChoiceGrading
  GradingStrategy <|.. FillBlankGrading
  GradingStrategy <|.. OrderingGrading
  GradingStrategy <|.. MatchingGrading
  class Grader {
    +grade(question, answer, points) number
    +total(scores) number
  }
  Grader --> GradingStrategy : chọn theo loại câu
  class PermutationBuilder {
    +create(exam, options) Permutation
    +build(exam, seed, options) Permutation
    +arrange(exam, permutation) LearnerQuestion[]
  }
  PermutationBuilder ..> SeededRandom : shuffleWithLocks(list, seed)

  class ExamsRepository {
    <<interface>>
    +findById(id)
    +replaceItems(examId, items, db)
    +startedExamIds(ids, now)
  }
  class PrismaExamsRepository
  ExamsRepository <|.. PrismaExamsRepository
  class ExamsService {
    +create(actor, input)
    +update(actor, id, input)
    +randomPick(actor, id, input)
    +duplicate(actor, id)
  }
  ExamsService --> ExamsRepository
  ExamsService --> QuestionsService : câu của ngân hàng
  ExamsService --> LockedShuffle : rút ngẫu nhiên
  ExamsService --> Clock

  class SessionsRepository {
    <<interface>>
    +list(classroomIds)
    +attemptStats(ids)
    +attemptsOf(learnerId, ids)
    +dueForAssignNotice(now)
    +claimNotice(id, notice, now, until) boolean
    +create(data, db)
  }
  class PrismaSessionsRepository
  SessionsRepository <|.. PrismaSessionsRepository
  class SessionsService {
    +schedule(actor, termId)
    +sendDueNotices(onError) number
    +list(actor, termId)
    +create(actor, input)
    +update(actor, id, input)
    +cancel(actor, id)
  }
  SessionsService --> SessionsRepository
  SessionsService --> ExamsService : lockForSession
  SessionsService --> ClassesService : classesForSessions, listMyClasses, recipientsOf
  SessionsService --> AcademicService : assertTermOpen
  SessionsService --> AuditLog
  SessionsService --> Clock
  SessionsService ..> SessionSchedule : trạng thái, mốc kết thúc
  SessionsService --> NotificationsService : giao ca, sắp mở
  class ScheduledJob {
    <<interface>>
    +name string
    +run(onError) number
  }
  class Scheduler {
    +tick()
    +start(intervalMs)
    +stop()
  }
  Scheduler --> ScheduledJob : mỗi 30 giây
  ScheduledJob ..> SessionsService : sendDueNotices
  ScheduledJob ..> AttemptsService : submitOverdue
  ScheduledJob ..> ProctoringService : detectLostSignals

  class NotificationsRepository {
    <<interface>>
    +createFor(recipientIds, notice, at)
    +listFor(recipientId, limit)
    +markRead(recipientId, ids)
  }
  class PrismaNotificationsRepository
  NotificationsRepository <|.. PrismaNotificationsRepository
  class Realtime {
    <<interface>>
    +toUser(userId, event, payload)
    +toSession(examSessionId, event, payload)
    +endSession(sessionId)
  }
  class SocketRelay {
    +attach(io)
  }
  Realtime <|.. SocketRelay
  class NotificationsService {
    +notify(recipients, notice, options)
    +list(userId)
    +markRead(userId, ids)
  }
  class AttemptsRepository {
    <<interface>>
    +findById(id)
    +listOf(sessionId, learnerId, db)
    +create(data, db)
  }
  class PrismaAttemptsRepository
  AttemptsRepository <|.. PrismaAttemptsRepository
  class AttemptsService {
    +prepare(actor, sessionId, userAgent)
    +start(actor, sessionId, userAgent)
    +get(actor, attemptId)
    +saveAnswers(actor, attemptId, input)
    +submit(actor, attemptId, input)
    +finish(attempt, content, method, at, db)
    +submitOverdue(onError) number
    +submitOfSession(sessionId, onError) number
    +forProctoring(actor, attemptId)
    +heartbeat(actor, attemptId)
    +markSignalLost() string[]
    +underViolationLock(attemptId, work)
    +deviceOf(userAgent)$ Device
  }
  class ProctoringRepository {
    <<interface>>
    +latestOpen(attemptId, db)
    +create(attemptId, data, db) string
    +merge(id, data, db)
  }
  class ViolationStateMachine {
    +apply(state, event, countedTypes) ViolationDecision
  }
  class PrismaProctoringRepository
  ProctoringRepository <|.. PrismaProctoringRepository
  class EventBudget {
    +take(attemptId) boolean
  }
  class ProctoringService {
    +receive(actor, payload) boolean
    +accept(actor, payload) violationId
    +heartbeat(actor, payload)
    +detectLostSignals() number
  }
  ProctoringService --> ProctoringRepository
  ProctoringService --> AttemptsService : forProctoring, underViolationLock, heartbeat, markSignalLost
  class ViolationControl {
    <<interface>>
    +setViolationCount(count)
    +stop(at)
  }
  AttemptsService ..> ViolationControl : cấp cho công việc dưới khóa
  class AttemptQueue {
    +run(key, task)
  }
  ProctoringService --> AttemptQueue : một transaction mỗi bài
  class AttemptObserver {
    <<interface>>
    +started(attempt, at)
    +submitted(attempt, at)
  }
  class MonitorFeed {
    +signalLost(attempt, at)
    +violation(attempt, at, detail)
    +updated(attempt, at)
  }
  AttemptObserver <|.. MonitorFeed
  AttemptsService --> AttemptObserver : sau khi vào thi, nộp bài
  ProctoringService --> MonitorFeed : vi phạm, mất tín hiệu
  MonitorFeed --> Realtime : monitor:event
  class MonitorService {
    +snapshot(actor, sessionId)
    +violationsOf(actor, attemptId)
    +canWatch(actor, sessionId) boolean
  }
  MonitorService --> SessionsService : quyền xem ca
  MonitorService --> ClassesService : thành viên lớp
  MonitorService --> AttemptsService : ofSession, byId
  MonitorService --> ProctoringRepository
  class RedAlerts {
    <<interface>>
    +raise(attempt, alert)
  }
  class TeacherAlerts
  RedAlerts <|.. TeacherAlerts
  ProctoringService --> RedAlerts : mức 3, mức 4
  TeacherAlerts --> NotificationsService : thông báo trong web
  TeacherAlerts --> PushService : thông báo đẩy
  TeacherAlerts --> ClassesService : người dạy của lớp
  class PushSender {
    <<interface>>
    +enabled boolean
    +publicKey string
    +send(subscription, payload)
  }
  class WebPushSender
  class DisabledPushSender
  PushSender <|.. WebPushSender
  PushSender <|.. DisabledPushSender
  class PushRepository {
    <<interface>>
    +save(userId, subscription, device)
    +remove(userId, endpoint)
    +listFor(userIds)
  }
  class PrismaPushRepository
  PushRepository <|.. PrismaPushRepository
  class PushService {
    +config()
    +subscribe(actor, input, device)
    +unsubscribe(actor, endpoint)
    +sendTo(userIds, message)
  }
  PushService --> PushSender
  PushService --> PushRepository
  class ConsentGate {
    <<interface>>
    +forExam(learnerId) state, cameraConsentAt, parentNeeded, birthDateNeeded
  }
  class ConsentService {
    +status(actor)
    +grant(actor, version)
    +withdraw(actor)
    +requestParent(actor, email)
    +parentLink(token)
    +parentAgree(token, input)
  }
  ConsentService --> Mailer : thư cho phụ huynh
  ConsentService --> AcademicService : loại trường, múi giờ
  ConsentGate <|.. ConsentService
  class ConsentRepository {
    <<interface>>
    +latestOwn(learnerId)
    +createOwn(learnerId, version, at)
    +withdrawOwn(learnerId, at)
    +learnerOf(learnerId)
    +givenParent(learnerId, version)
    +pendingParent(learnerId)
    +replaceParentRequest(learnerId, data, notIfExpiresAfter) boolean
    +parentByToken(tokenHash)
    +grantParent(id, data) boolean
  }
  class PrismaConsentRepository
  ConsentRepository <|.. PrismaConsentRepository
  ConsentService --> ConsentRepository
  AttemptsService --> ConsentGate : vào thi, dong_y_luc
  class EvidenceStore {
    <<interface>>
    +save(key, bytes)
    +read(key) bytes
    +remove(key)
  }
  class DiskEvidenceStore
  class MemoryEvidenceStore
  EvidenceStore <|.. DiskEvidenceStore
  EvidenceStore <|.. MemoryEvidenceStore
  class UrlSigner {
    +sign(id, ttl) exp, sig
    +verify(id, exp, sig) boolean
  }
  class EvidenceService {
    +upload(actor, attemptId, violationId, bytes)
    +link(actor, violationId) url, expiresAt
    +open(violationId, exp, sig) bytes
    +deleteOfEndedTerms(onError) number
  }
  class OncePerDay {
    +run(onError) number
  }
  OncePerDay ..> EvidenceService : mỗi ngày, xóa ảnh của kì đã kết thúc
  EvidenceService --> EvidenceStore : uploads/evidence/
  EvidenceService --> UrlSigner : link 10 phút
  EvidenceService --> ProctoringRepository : anh_chup
  EvidenceService --> AttemptsService : requireOwn
  EvidenceService --> SessionsService : người dạy của lớp
  ProctoringService --> EventBudget : giới hạn tần suất
  ProctoringService --> ViolationStateMachine : gộp 3 giây, mức 1 đến 4
  ProctoringService --> Realtime : attempt:violation, attempt:updated
  ProctoringService --> Clock
  AttemptsService --> AttemptsRepository
  AttemptsService --> SessionsService : forLearner, lockForAttempt
  AttemptsService --> ExamsService : contentForAttempt
  AttemptsService --> PermutationBuilder : hoan_vi
  AttemptsService --> Grader : chấm khi nộp
  class ResultsService {
    +result(actor, attemptId)
    +mine(actor)
  }
  ResultsService --> AttemptsRepository
  ResultsService --> SessionsService : ofAttempt, endsAt
  ResultsService --> ExamsService : contentForAttempt
  ResultsService ..> PermutationBuilder : thứ tự của bài
  class ReportsService {
    +sessionResults(actor, sessionId)
    +resultsFile(actor, sessionId)
    +termReport(actor, termId, classId)
  }
  class SessionReportBuilder {
    +build(members, questions, attempts) SessionReport
    +summarize(rows, members) ScoreSummary
  }
  class ResultsWorkbook {
    +build(results, school) Buffer
  }
  ReportsService --> SessionsService : get, list (quyền xem)
  ReportsService --> ClassesService : thành viên, sĩ số
  ReportsService --> ExamsService : contentForAttempt
  ReportsService --> AttemptsService : reportOfSession, figuresOfSessions
  ReportsService --> MonitorService : countedOfSession, standingBySession
  ReportsService --> AcademicService : loại trường, múi giờ
  ReportsService --> SessionReportBuilder
  ReportsService --> ResultsWorkbook
  class SettingsRepository {
    <<interface>>
    +get(key)
    +set(key, value, db)
  }
  class PrismaSettingsRepository
  SettingsRepository <|.. PrismaSettingsRepository
  class AuditReader {
    <<interface>>
    +page(filter, skip, take)
  }
  class PrismaAuditReader
  AuditReader <|.. PrismaAuditReader
  class SettingsService {
    +proctoringDefaults()
    +sessionDefaults()
    +updateProctoringDefaults(actor, input)
    +aiSettings()
    +updateAiSettings(actor, input)
    +auditLog(query)
  }
  SettingsService --> SettingsRepository
  SettingsService --> AuditReader
  SettingsService --> AuditLog
  class SwitchableAiProvider
  AiProvider <|.. SwitchableAiProvider
  SwitchableAiProvider --> FallbackProvider : nhà dự phòng của môi trường
  SwitchableAiProvider ..> SettingsService : nhà đang chọn
  AiService ..> SettingsService : hạn mức (AiSettingsSource)
  AttemptsService --> Clock
  ExamsService --> QuestionsService : forAttempt
  NotificationsService --> NotificationsRepository
  NotificationsService --> Realtime : đẩy notification:new
  NotificationsService --> Mailer
  NotificationsService --> Clock
  AuthGateway --> Realtime : đóng socket khi đăng xuất
```

Gói dùng chung `packages/shared` (US-16, dùng cho cả máy chủ và giao diện):

```mermaid
classDiagram
  class QuestionRules~Draft~ {
    <<interface>>
    +check(draft) RuleIssue[]
  }
  class SingleChoiceRules
  class MultipleChoiceRules
  class FillBlankRules
  class OrderingRules
  class MatchingRules
  QuestionRules <|.. SingleChoiceRules
  QuestionRules <|.. MultipleChoiceRules
  QuestionRules <|.. FillBlankRules
  QuestionRules <|.. OrderingRules
  QuestionRules <|.. MatchingRules
  class questionDraftSchema {
    <<Zod schema>>
  }
  questionDraftSchema --> QuestionRules : superRefine theo loại câu
  class QuestionValidator {
    +validate(drafts, sources) ValidationResult
    +findDuplicates(drafts, bank) DuplicateWarning[]
    +describe(error)$ string
  }
  QuestionValidator --> questionDraftSchema
  class QuestionReader~Source~ {
    <<interface>>
    +read(source) ReadResult
  }
  class TextQuestionReader {
    +read(text) ReadResult
    -split(text) Block[]
    -readAnswer(block, letters) string[]
  }
  QuestionReader <|.. TextQuestionReader
  TextQuestionReader --> QuestionValidator : lỗi theo dòng
  class SessionSchedule {
    +state(now, attempts) SessionState
    +deadline(startedAt, extraMinutes) Date
    +end(maxExtraMinutes) Date
  }
  class scheduleSchema {
    <<Zod schema>>
  }
  class getSessionState {
    <<function>>
  }
  class SessionState {
    <<enumeration>>
    chua_giao
    da_giao
    dang_mo
    dong_vao_thi
    da_ket_thuc
    da_huy
  }
  getSessionState ..> SessionSchedule
  SessionSchedule ..> SessionState : suy ra từ giờ máy chủ
  scheduleSchema ..> SessionSchedule : cùng quy tắc giờ
```

Ghi chú cho Bản 6 (AI xuất câu hỏi có cấu trúc):
- `z.toJSONSchema(questionDraftSchema)` chạy được; phần `superRefine` bị bỏ qua.
- Chế độ strict của Groq hay OpenAI đòi mọi trường bắt buộc và `additionalProperties: false`, nên sẽ vướng hai chỗ: `z.record` ở `correct` (của câu điền chỗ trống và nối cặp) và các trường tùy chọn.
- Có hai cách làm: dùng chế độ không strict hoặc `json_object`; hoặc dùng một schema riêng cho đường truyền (record thành mảng `{key, value}`, trường tùy chọn thành nullable) rồi đổi về `QuestionDraft`.
- Dù chọn cách nào, kết quả của AI luôn phải qua `QuestionValidator.validate`.

Mẫu thiết kế trong sơ đồ:
- **Repository:** mọi `…Repository` cùng lớp `Prisma…` cài đặt nó.
- **Adapter:** `Mailer`, `SmsSender`, `SheetReader`, `Realtime` (`SocketRelay` bọc Socket.IO, test không cần socket).
- **Factory:** `createMailer`, `createSmsSender` chọn lớp theo cấu hình.
- **Strategy:** `JoinCodeGenerator` (test tiêm một bộ sinh mã cố định), `QuestionRules` và `GradingStrategy`, mỗi loại câu một lớp.
- **State (suy ra, không lưu):** `SessionSchedule.state(now, …)` tính trạng thái ca thi từ giờ máy chủ, nên không cần bộ đếm giờ nào để đổi trạng thái.
- **Factory phía giao diện:** `QuestionView` tra bảng component theo loại câu.
- **Tiêm phụ thuộc qua constructor:** mọi service.

### 3.2 AI camera phía giao diện (Bản 5, US-38)

Mô hình chạy trên thiết bị người học. Trình duyệt báo sự kiện 01–03 và 11 qua `proctor:event`. Máy chủ kiểm tra cấu hình, sự đồng ý và phiên làm bài trước khi xử lý.

```mermaid
classDiagram
  class CameraMonitor {
    +stream MediaStream
    +state cameraOn, faces
    +start()
    +stop()
  }
  class CameraPorts {
    <<interface>>
    +getUserMedia(constraints)
    +createWorker() Worker
    +openVideo(stream) CameraVideo
    +now() number
  }
  class CameraRules {
    +observe(reading, at) CameraType[]
    +reset()
  }
  class Stretch {
    +step(holds, at) CameraType
    +reset()
  }
  class FaceAnalyzer {
    +create(device, base, phoneDetection)$ FaceAnalyzer
    +analyze(frame, at) FaceReading
    +close()
  }
  CameraMonitor --> CameraPorts : trình duyệt thật hoặc bản giả khi test
  CameraMonitor --> CameraRules : số mặt, góc quay
  CameraRules *-- Stretch : 01, 02, 03, 11
  CameraMonitor ..> FaceAnalyzer : ImageBitmap qua Web Worker
```

- `CameraMonitor` gửi một khung hình mỗi lần (5/giây trên máy tính, 2/giây trên điện thoại) và chỉ gửi khung mới khi worker đã trả lời, nên giao diện không phải chờ AI.
- `FaceAnalyzer` (trong `proctoring.worker.ts`) bọc MediaPipe: Face Detector đếm mặt, Face Landmarker (chỉ máy tính) cho góc quay đầu (`yawDegrees`).
- `CameraRules` là lớp thuần, nhận giờ theo từng khung hình nên test không cần đồng hồ.
- `useCamera` (hook React) tạo và dừng `CameraMonitor` theo vòng đời trang H3, H4.

- Khi bật phát hiện điện thoại, worker tải thêm [EfficientDet Lite0 int8 phiên bản 1](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite) từ bản sao trong `client/public/models/`. Nếu nhãn `cell phone` đạt từ 0,15 đến dưới 0,55 và khung hình không vuông, worker kiểm tra lại trên vùng vuông quanh vật. Chỉ kết quả đạt ít nhất 0,55 ở một trong hai lần mới xác nhận điện thoại trong khung hình đó. Sau 2,5 giây liên tục, trang thi hiển thị thông báo bên cạnh số khuôn mặt và gửi sự kiện 11 một lần cho đến khi vật biến mất.
- Khi thấy điện thoại và từ hai khuôn mặt trở lên, worker loại các khung mặt có ít nhất 75% diện tích nằm trong vùng điện thoại, giữ tối thiểu một mặt. Cách này giảm nguy cơ đếm cụm ống kính là mặt thứ hai. Hai mặt riêng biệt ngoài vùng điện thoại vẫn có thể gây cảnh báo 02. Các ngưỡng này cần được đánh giá thêm trên thiết bị thật.

## 4. Cơ sở dữ liệu

Bản 0.8 thêm cờ `luu_tru` cho lớp, đề và hai cột trên `bai_thi`. Cột `phien_lam_bai` chứa giá trị băm từ phiên đăng nhập và mã tab. Cột `lich_su_chuyen` lưu thời điểm và loại thiết bị. Khi chuyển, máy chủ khóa dòng, so phiên bản lịch sử và thay quyền trong cùng giao dịch. Tab cũ kiểm tra lại quyền qua HTTP khi nhận tín hiệu chuyển và định kỳ. Mất kết nối có thể làm chậm việc che đề. Đáp án chờ gửi lưu trong `sessionStorage` riêng của tab và không chuyển sang thiết bị mới.


CSDL lưu giờ theo **UTC**; giao diện hiển thị giờ Việt Nam. Nội dung riêng từng loại câu nằm trong cột JSON. Khóa chính là chuỗi `cuid`. Danh sách cột đầy đủ: HD mục 6.1 và `server/prisma/schema.prisma` (model và field đặt tên tiếng Anh, `@@map`/`@map` giữ tên bảng và cột tiếng Việt không dấu; tên bảng trong MySQL viết thường, xem ADR 0002).

```mermaid
erDiagram
  NGUOI_DUNG ||--o{ TAI_KHOAN_LIEN_KET : "đăng nhập bằng"
  NGUOI_DUNG ||--o{ PHIEN_DANG_NHAP : "có"
  NGUOI_DUNG ||--o{ DONG_Y : "đồng ý giám sát"
  NAM_HOC ||--o{ HOC_KY : "gồm"
  HOC_KY ||--o{ LOP_HOC : "có"
  MON_HOC ||--o{ LOP_HOC : "được dạy ở"
  NGUOI_DUNG ||--o{ LOP_HOC : "dạy"
  LOP_HOC ||--o{ THANH_VIEN_LOP : "có"
  NGUOI_DUNG ||--o{ THANH_VIEN_LOP : "tham gia"
  MON_HOC ||--o{ CAU_HOI : "ngân hàng"
  MON_HOC ||--o{ DE_THI : "có"
  DE_THI ||--o{ DE_THI_CAU_HOI : "gồm"
  CAU_HOI ||--o{ DE_THI_CAU_HOI : "thuộc"
  DE_THI ||--o{ CA_THI : "giao thành"
  LOP_HOC ||--o{ CA_THI : "được giao"
  CA_THI ||--o{ BAI_THI : "có"
  NGUOI_DUNG ||--o{ BAI_THI : "làm"
  BAI_THI ||--o{ TRA_LOI : "gồm"
  CAU_HOI ||--o{ TRA_LOI : "cho câu"
  BAI_THI ||--o{ VI_PHAM : "ghi nhận"
  NGUOI_DUNG ||--o{ BAN_NHAP : "tạo"
  BAN_NHAP }o--o| DE_THI : "thành"
  NGUOI_DUNG ||--o{ PHIEN_AI : "trò chuyện"
  NGUOI_DUNG ||--o{ THONG_BAO : "nhận"
  NGUOI_DUNG ||--o{ DANG_KY_DAY : "đăng ký"
  NGUOI_DUNG ||--o{ NHAT_KY : "thực hiện"

  NGUOI_DUNG {
    string id PK
    string ho_ten
    string email UK
    string so_dien_thoai UK
    enum vai_tro "nguoi_hoc, nguoi_day, quan_tri"
    string ma_so UK
    string lop_goc
    date ngay_sinh
  }
  LOP_HOC {
    string id PK
    string hoc_ky_id FK
    string mon_hoc_id FK
    string nguoi_day_id FK
    string ten_lop
    string ma_tham_gia UK
  }
  CAU_HOI {
    string id PK
    string mon_hoc_id FK
    enum loai "mot_dap_an, nhieu_dap_an, keo_tha, noi_cap"
    json noi_dung
    json dap_an
    float diem_mac_dinh
    datetime xoa_luc
  }
  CA_THI {
    string id PK
    string de_thi_id FK
    string lop_id FK
    datetime giao_luc
    datetime mo_luc
    datetime dong_luc
    int thoi_luong_phut
    bool vao_muon_du_gio
    json cau_hinh
    datetime huy_luc
  }
  BAI_THI {
    string id PK
    string ca_thi_id FK
    string nguoi_hoc_id FK
    int lan_thu
    enum trang_thai "dang_lam, da_nop, bi_dung"
    int so_vi_pham "0..3"
    json hoan_vi
    datetime han_nop_luc
    enum cach_nop "nguoi_hoc, het_gio, may_chu, dung_bai"
    float diem
  }
  VI_PHAM {
    string id PK
    string bai_thi_id FK
    string loai "01..10"
    bool duoc_tinh
    int muc "1..4"
    datetime thoi_diem
    string anh_chup
    enum xu_ly "chua, da_go"
  }
```

Các bảng không có trong sơ đồ vì không có quan hệ khóa ngoại: `CAU_HINH_TRUONG` (một dòng), `CAU_HINH_GIAM_SAT` (khóa – giá trị), `MA_XAC_MINH` (Better Auth).

Chỉ mục và ràng buộc quan trọng (HD mục 6.2): email, số điện thoại, mã số duy nhất khi có; `ma_tham_gia` duy nhất; `BAI_THI (ca_thi_id, nguoi_hoc_id, lan_thu)` duy nhất; chỉ mục `VI_PHAM (bai_thi_id, thoi_diem)`, `CA_THI (mo_luc, dong_luc)`, `BAI_THI (trang_thai, han_nop_luc)` cho vòng lặp nền. Ràng buộc nghiệp vụ kiểm tra trong service: `giao_luc ≤ mo_luc < dong_luc`, `thoi_luong_phut > 0`.

## 5. Mô hình use case

```mermaid
flowchart LR
  NH(["Người học"])
  ND(["Người dạy"])
  QT(["Quản trị viên"])
  PH(["Phụ huynh"])
  HT(["Hệ thống (vòng lặp nền)"])

  subgraph UC["Website thi trắc nghiệm"]
    U1(["Đăng nhập"])
    U2(["Xem lịch thi, vào lớp bằng mã"])
    U3(["Làm bài thi"])
    U4(["Giám sát hành vi"])
    U5(["Xem kết quả, ảnh bằng chứng của mình"])
    U6(["Quản lý lớp và người học"])
    U7(["Quản lý ngân hàng câu hỏi"])
    U8(["Tạo đề thi"])
    U9(["Nhập đề từ file"])
    U10(["Tạo đề bằng AI"])
    U11(["Lên lịch ca thi"])
    U12(["Giám sát trực tiếp"])
    U13(["Gỡ vi phạm, mở lại bài, cộng phút"])
    U14(["Xem kết quả, thống kê, xuất Excel"])
    U15(["Quản lý tài khoản, cấp quyền"])
    U16(["Cấu hình trường, học vụ, hệ thống"])
    U17(["Xác nhận đồng ý qua email"])
    U18(["Thông báo, tự nộp bài quá hạn"])
  end

  NH --- U1 & U2 & U3 & U5
  ND --- U1 & U6 & U7 & U8 & U11 & U12 & U14
  QT --- U1 & U15 & U16
  PH --- U17
  HT --- U18
  U3 -. "include" .-> U4
  U9 -. "extend" .-> U8
  U10 -. "extend" .-> U8
  U12 -. "include" .-> U13
```

## 6. Sơ đồ hoạt động: làm bài thi có giám sát

```mermaid
flowchart TD
  A([Mở H3 Chuẩn bị vào thi]) --> B{Đã tới giờ mở?}
  B -- chưa --> B1[Đếm ngược tới giờ mở] --> B
  B -- rồi --> C{Đã đồng ý giám sát?}
  C -- chưa --> C1[Màn hình đồng ý]
  C1 -- từ chối --> C2([Không vào thi; liên hệ người dạy])
  C1 -- đồng ý --> D
  C -- đã rút lại --> D1
  C -- rồi --> D{Dưới 16 tuổi và chưa có<br/>đồng ý của phụ huynh?}
  D -- đúng --> D1[Camera tắt, chỉ giám sát trình duyệt]
  D -- không --> D2[Kiểm tra camera và mạng]
  D1 --> E[Bấm Vào thi]
  D2 --> E
  E --> F[Máy chủ tạo bài thi: hoán vị, hạn nộp]
  F --> G[Làm từng câu; tự lưu mỗi 10 giây]
  G --> H{Có sự kiện giám sát?}
  H -- có --> I[Máy chủ quyết định mức]
  I --> J{Lần vi phạm thứ 4?}
  J -- đúng --> K([Dừng bài, nộp phần đã làm])
  J -- chưa --> G
  H -- không --> L{Bấm nộp hoặc hết giờ?}
  L -- chưa --> G
  L -- rồi --> M[Nộp bài và chấm]
  M --> N([H5 Kết quả theo chế độ xem lại])
```

## 7. Sơ đồ tuần tự

### 7.1 Vào thi

```mermaid
sequenceDiagram
  actor NH as Người học
  participant C as Trình duyệt (H3, H4)
  participant R as Route /api/sessions/:id/start
  participant EX as exams (service)
  participant AT as attempts (service)
  participant DB as MySQL

  NH->>C: Bấm "Vào thi"
  C->>R: POST /api/sessions/:id/start (thiết bị)
  R->>EX: lấy ca thi và cấu hình
  EX-->>R: ca thi, trạng thái theo Clock
  R->>AT: start(ca thi, người học, thiết bị)
  AT->>AT: kiểm tra: dang_mo, thuộc lớp, còn lượt, thiết bị, đồng ý
  alt đã có bài dang_lam
    AT->>DB: đọc bài hiện có
  else chưa có bài
    AT->>AT: sinh seed và hoán vị, tính han_nop_luc
    AT->>DB: INSERT BAI_THI
  end
  AT-->>R: bài thi
  R-->>C: đề đã xáo (không đáp án), trả lời đã lưu, giờ máy chủ, hạn nộp
  C->>C: tính độ lệch đồng hồ, bắt đầu đếm ngược
  C->>R: socket attempt:join
```

### 7.2 Ghi nhận vi phạm

```mermaid
sequenceDiagram
  participant C as Trang thi (bộ thu sự kiện)
  participant IO as Socket.IO
  participant P as proctoring (service)
  participant F as applyViolation (hàm thuần)
  participant AT as attempts (service)
  participant DB as MySQL
  participant G as Trang giám sát G8
  participant N as notify (push)

  C->>IO: proctor:event (attemptId, type, at)
  IO->>P: handleEvent
  P->>DB: đọc bài thi và vi phạm gần nhất
  P->>F: applyViolation(state, event, config, now)
  F-->>P: newState, counted, level, actions
  P->>DB: lưu VI_PHAM (gộp nếu trong 3 giây), cập nhật so_vi_pham
  opt level = 4
    P->>AT: dừng bài, nộp phần đã làm (cach_nop = dung_bai), chấm
  end
  P-->>C: attempt:violation (level, count, reason)
  P-->>G: monitor:event
  opt level từ 3 trở lên
    P->>N: thông báo đẩy cho người dạy của lớp
  end
  opt camera đang bật
    C->>P: POST /api/attempts/:id/violations/:vid/evidence (ảnh JPEG)
  end
```

### 7.3 Nộp bài

```mermaid
sequenceDiagram
  actor NH as Người học
  participant C as Trang thi
  participant R as Route /api/attempts/:id
  participant AT as attempts (service)
  participant GR as grading (Strategy)
  participant DB as MySQL
  NH->>C: Bấm "Nộp bài" và xác nhận
  C->>R: POST /submit { method: nguoi_hoc, answers: các câu chưa gửi }
  R->>AT: submit(attemptId, input)
  AT->>DB: SELECT ... FROM bai_thi ... FOR UPDATE (vẫn dang_lam?)
  AT->>DB: lưu các câu mới hơn bản đã có (trước hạn nộp)
  AT->>AT: finish(attempt, đề, method)
  loop từng câu của đề
    AT->>GR: Grader.grade(câu, câu trả lời, điểm trong đề)
    GR-->>AT: điểm (làm tròn 2 chữ số)
  end
  AT->>DB: điểm từng câu, tổng điểm, điểm tối đa, nop_luc, cach_nop
  R-->>C: { status: da_nop, submittedAt }
  C->>C: xóa bản lưu trên máy, chuyển tới H5
  Note over C,AT: Hết giờ: trình duyệt tự gọi submit (het_gio), thử lại tới khi được.<br/>Trang đã đóng: vòng lặp nền nộp sau hạn + 60 giây (may_chu) bằng cùng finish().
```

### 7.4 Nhập đề

```mermaid
sequenceDiagram
  actor ND as Người dạy
  participant C as G4 Nhập đề
  participant R as Route /api/imports, /api/drafts
  participant IM as import (service)
  participant Q as questions (service)
  participant EX as exams (service)
  participant DB as MySQL

  ND->>C: Dán văn bản hoặc tải file
  C->>R: POST /imports/text hoặc /imports/file
  R->>IM: đọc bằng Adapter theo định dạng (dán, Word, Excel)
  IM->>Q: kiểm tra schema Zod, quy tắc 7.2, trùng câu
  IM->>DB: INSERT BAN_NHAP (nội dung, lỗi theo dòng)
  R-->>C: bản nháp và lỗi
  loop tới khi hết lỗi
    ND->>C: sửa thẻ câu hỏi
    C->>R: PATCH /drafts/:id (lưu và kiểm tra lại)
  end
  ND->>C: Bấm "Tạo đề"
  C->>R: POST /drafts/:id/create-exam
  R->>IM: createExam(draft)
  IM->>Q: tạo CAU_HOI (nguồn nhap_file)
  IM->>EX: tạo DE_THI và DE_THI_CAU_HOI
  R-->>C: đề thi, gợi ý "Lên lịch ca thi"
```

## 8. Sơ đồ trạng thái

### 8.1 Ca thi (suy ra từ giờ máy chủ, không lưu cột trạng thái)

```mermaid
stateDiagram-v2
  [*] --> chua_giao
  chua_giao --> da_giao: now ≥ giao_luc
  da_giao --> dang_mo: now ≥ mo_luc
  dang_mo --> dong_vao_thi: now ≥ dong_luc
  dong_vao_thi --> da_ket_thuc: now ≥ ket_thuc hoặc không còn bài dang_lam
  chua_giao --> da_huy: hủy
  da_giao --> da_huy: hủy
  dang_mo --> da_huy: hủy
  da_ket_thuc --> [*]
  da_huy --> [*]
```

`ket_thuc = dong_luc + thoi_luong` (hoặc `dong_luc` nếu cắt theo giờ đóng) cộng phút cộng thêm lớn nhất. Đáp án đúng chỉ công bố sau mốc này.

### 8.2 Bài thi

```mermaid
stateDiagram-v2
  [*] --> dang_lam: vào thi
  dang_lam --> da_nop: người học nộp, hết giờ, hoặc máy chủ tự nộp
  dang_lam --> bi_dung: vi phạm lần 4 (nộp phần đã làm)
  bi_dung --> dang_lam: người dạy mở lại (bộ đếm giữ 3/3)
  da_nop --> [*]
  bi_dung --> [*]
```

### 8.3 Bộ đếm vi phạm của một bài

```mermaid
stateDiagram-v2
  direction LR
  [*] --> M0
  M0 --> M1: vi phạm được tính (nhắc nhở)
  M1 --> M2: vi phạm được tính (cảnh báo)
  M2 --> M3: vi phạm được tính (báo đỏ)
  M3 --> Dung: vi phạm được tính (dừng thi, tự nộp)
  M1 --> M0: người dạy gỡ
  M2 --> M1: người dạy gỡ
  M3 --> M2: người dạy gỡ
  Dung --> M3: người dạy mở lại
```

Quy tắc: sự kiện của cùng một bài trong 3 giây gộp thành một lần; mặc định tính mọi loại phát hiện được (01 đến 05, 07 đến 10; người dạy tắt được từng loại); không có loại 06, mất mạng không phải vi phạm và không ghi thành vi phạm; chỉ máy chủ đếm.

## 9. API và sự kiện thời gian thực

> Chép nguyên văn từ HD mục 9. Đây là danh sách tối thiểu; endpoint thêm mới phải được ghi bổ sung ở đây.

Tiền tố `/api`. Phản hồi lỗi thống nhất `{ error: { code, message, details? } }` (message tiếng Việt). Phân quyền bằng middleware theo vai trò và theo quyền sở hữu (người dạy chỉ thấy lớp của mình). Mọi đầu vào kiểm tra bằng Zod.

### 9.1 REST (danh sách tối thiểu)

| Nhóm | Endpoint |
|---|---|
| Auth | `/api/auth/*` (Better Auth), `GET /api/me`, `PATCH /api/me` (họ tên, ngày sinh, mã số), `GET /api/config` (loại trường, tên hệ thống, các cách đăng nhập đang bật) |
| Quản trị | `GET/PATCH /api/admin/school`, CRUD `/api/admin/years`, `/api/admin/terms`, `/api/admin/subjects`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `GET/PATCH /api/admin/proctoring-defaults`, `GET/PATCH /api/admin/ai-settings` (chỉ chọn nhà đã có khóa), `GET /api/admin/audit-log?actor=&action=&from=&to=&page=`; `GET /api/session-defaults` (người dạy: cấu hình mà ca mới bắt đầu từ đó) |
| Lớp | `GET/POST /api/classes?termId=`, `GET/PATCH/DELETE /api/classes/:id`, `POST /api/classes/:id/members/import` (Excel), `POST /api/classes/:id/members/home-class`, `DELETE /api/classes/:id/members/:userId`, `POST /api/classes/join` (mã tham gia), `GET /api/me/classes` |
| Câu hỏi | `GET/POST /api/questions?subjectId=&chapter=&difficulty=&type=&source=`, `GET/PATCH/DELETE /api/questions/:id` |
| Nhập đề | `POST /api/imports/text`, `POST /api/imports/file?subjectId=&name=` (thân là byte của file .docx/.xlsx/.csv, tối đa 5 MB), `GET /api/imports/template.xlsx`, `GET /api/drafts` (bản nháp chưa tạo đề), `GET/PATCH /api/drafts/:id` (PATCH lưu danh sách câu và kiểm tra lại, thay cho `/validate` riêng), `POST /api/drafts/:id/create-exam` (một giao dịch: `CAU_HOI` + `DE_THI` sẵn sàng, bản nháp `da_tao_de`) |
| AI | `GET /api/ai/usage` (`{ used, limit, provider }`), `GET/POST /api/ai/sessions`, `GET /api/ai/sessions/:id`, `POST /api/ai/sessions/:id/chat` (SSE: sự kiện `delta` từng đoạn chữ, `done` kèm lượt đã dùng, `error` khi đứt giữa chừng; lỗi trước đoạn đầu là lỗi JSON thường), `POST /api/ai/drafts/:id/regenerate` ("Tạo lại câu này": viết lại một câu cùng loại), `POST /api/ai/generate` → tạo `BAN_NHAP` (nguồn `ai`), `POST /api/ai/normalize` `{ draftId }` (US-48: viết lại văn bản gốc của bản nháp dán hoặc Word theo quy ước, đọc và kiểm tra lại; vẫn là bản nháp; 409 `NOT_TEXT_DRAFT` với bản nháp Excel hay AI); chỉ người dạy và quản trị viên, người học nhận 403; 429 `AI_QUOTA` khi hết lượt, 503 `AI_UNAVAILABLE`, 502 `AI_INVALID_OUTPUT` (ADR 0017) |
| Đề thi | `GET/POST /api/exams`, `GET/PATCH /api/exams/:id`, `POST /api/exams/:id/duplicate`, `POST /api/exams/:id/random-pick` |
| Ca thi | `GET/POST /api/sessions` (nhiều lớp → nhiều ca), `GET/PATCH /api/sessions/:id`, `POST /api/sessions/:id/cancel`, `GET /api/sessions/:id/monitor` (ảnh chụp trạng thái cho trang giám sát), `GET /api/sessions/:id/results` (bảng điểm, tỷ lệ đúng từng câu và báo cáo vi phạm; đã gộp `/stats` của HD 9.1), `GET /api/sessions/:id/results.xlsx`, `GET /api/reports?termId=&classId=` (báo cáo theo kì hoặc lớp, bỏ ca đã hủy) |
| Người học | `GET /api/me/schedule?termId=` (H1), `GET /api/sessions/:id/prepare` (H3); đồng ý giám sát xem dòng "Đồng ý" |
| Làm bài | `POST /api/sessions/:id/start` → `BAI_THI`, `GET /api/attempts/:id` (đề đã xáo, không đáp án, trả lời đã lưu, giờ máy chủ, hạn nộp, số vi phạm), `PUT /api/attempts/:id/answers` (gói nhiều câu), `POST /api/attempts/:id/submit`, `GET /api/attempts/:id/result` (theo chế độ xem lại), `GET /api/me/results` (H5) |
| Giám sát | `GET /api/attempts/:id/violations` (người học xem vi phạm được tính của mình), `GET /api/monitor/attempts/:id/violations` (người dạy xem cả nhật ký), `POST /api/attempts/:id/violations/:vid/evidence` (ảnh), `GET /api/evidence/:vid` (URL có chữ ký, cho người dạy của lớp và chính người học), `POST /api/violations/:id/dismiss`, `POST /api/attempts/:id/reopen`, `POST /api/attempts/:id/extra-time` |
| Đồng ý | `GET /api/me/consent`, `POST /api/me/consent` (đồng ý phiên bản hiện tại), `POST /api/me/consent/withdraw`, `POST /api/me/consent/parent` (gửi thư cho phụ huynh), `POST /api/parent-consent/view` và `/agree` (công khai; mã liên kết trong thân yêu cầu, không nằm trong URL) |
| Thông báo đẩy | `GET /api/push/config` (`{ enabled, publicKey }`; tắt khi thiếu khóa VAPID), `POST /api/push/subscriptions` (đăng ký của trình duyệt), `DELETE /api/push/subscriptions` `{ endpoint }`; chỉ người dạy và quản trị viên (US-37) |
| Thông báo | `GET /api/notifications`, `POST /api/notifications/read` |
| Hệ thống | `GET /api/health`, `GET /api/time` (giờ máy chủ) |

Endpoint thêm ở Bản 1 (ngoài danh sách tối thiểu):

| Endpoint | Việc | Quyền |
|---|---|---|
| `POST /api/auth/phone-number/send-otp` (Better Auth, qua cổng) | Gửi OTP tới số điện thoại (giả: ghi ra log máy chủ) | Khách |
| `POST /api/phone/sign-up` | Kiểm OTP đã gửi, tạo tài khoản với họ tên và mật khẩu, trả cookie phiên | Khách |
| `GET /api/config` | Cấu hình công khai: loại trường, tên hệ thống, cách đăng nhập đang bật (US-11) | Khách |
| `GET /api/me`, `PATCH /api/me` | Xem và sửa hồ sơ (họ tên, ngày sinh, mã số) (US-10) | Đã đăng nhập |
| `GET /api/admin/users`, `PATCH /api/admin/users/:id/role` | Danh sách người dùng; cấp hoặc thu quyền người dạy, có ghi `NHAT_KY` (US-09) | Quản trị viên |
| `POST /api/auth/change-password` (Better Auth, qua cổng) | Đổi mật khẩu ở C2; hủy các phiên khác | Đã đăng nhập |

Endpoint thêm ở Bản 2:

| Endpoint | Việc | Quyền |
|---|---|---|
| `GET /api/terms` | Mọi kì học (mới nhất trước), kèm tên năm học, cho bộ chọn kì học (US-12, US-13) | Đã đăng nhập |
| `GET /api/subjects` | Mọi môn học (theo mã), cho bộ chọn môn của người dạy (US-12) | Người dạy, quản trị viên |

Quy tắc chung của CRUD học vụ (US-12): ngày kết thúc trước ngày bắt đầu thì trả 400, `details` chỉ vào `endDate`. Khi sửa một phần, máy chủ so với ngày đang lưu. Trùng tên năm học, tên kì học trong cùng năm hoặc mã môn thì trả 409, `details` chỉ vào trường trùng. Xóa mục đang được dùng (năm học còn kì, kì có lớp, môn có lớp, câu hỏi hoặc đề) thì trả 409. Kì học phải nằm trong khoảng ngày của năm học: kì lọt ra ngoài thì trả 400 chỉ vào `startDate` hoặc `endDate`; thu hẹp năm học làm một kì lọt ra ngoài cũng trả 400. Kì `da_ket_thuc` không mở lại được (400, `details` chỉ vào `status`). Đổi loại trường hoặc tên trường thì ghi `NHAT_KY` (`school.update`, giá trị trước và sau) trong cùng transaction; lưu mà không đổi gì thì không ghi.

Lớp học (US-14, module `server/src/classes/`):

- **Mã tham gia:** 8 ký tự lấy từ 32 ký tự (bỏ 0, O, 1, I cho khỏi đọc nhầm), sinh ngẫu nhiên bằng `crypto.randomInt`. Nếu trùng chỉ mục duy nhất thì sinh lại, tối đa 5 lần. Người học gõ chữ thường hay có khoảng trắng vẫn được.
- **Quyền:** chỉ người dạy được tạo lớp và là chủ lớp đó. Chủ lớp và quản trị viên xem, sửa được lớp; người dạy khác nhận 403. Quản trị viên không tạo lớp (mục 8.2: lớp do người dạy tạo).
- **Kì đã kết thúc:** mọi thao tác ghi (tạo, đổi tên, xóa lớp, xóa thành viên, vào lớp) gọi `academic.assertTermOpen` và trả 409 `TERM_CLOSED`. Xem thì vẫn được.
- **Vào lớp:** `POST /api/classes/join` chỉ dành cho người học. Vào hai lần, kể cả hai yêu cầu cùng lúc, không tạo dòng trùng. Người đã là thành viên vào lại vẫn thành công, kể cả khi kì đã kết thúc. Người mới vào lớp của kì đã kết thúc nhận 409 với câu dành cho người học. Mã sai trả 404. Sai quá 10 lần trong 15 phút thì trả 429 (đếm theo từng người học).
- **Xóa lớp:** lớp đã có ca thi thì không xóa được (409).

Ngân hàng câu hỏi (US-17, module `server/src/questions/`):

- `GET/POST /api/questions`, `GET/PATCH/DELETE /api/questions/:id`, chỉ cho người dạy và quản trị viên; người học luôn nhận 403.
- Câu hỏi được lưu tách làm hai phần: `noi_dung` (phần hiển thị) và `dap_an` (đáp án), bằng `splitQuestion` trong `packages/shared`. Thứ gửi cho người học (từ Bản 3) chỉ lấy từ `learnerView`, không có đáp án.
- Bỏ trường `dap_an` đi chưa đủ, vì đáp án còn có thể suy ra từ id và thứ tự. Trước khi lưu, `AnswerScrambler` làm hai việc:
  - đổi id của thẻ kéo thả và của mục nối thành id ngẫu nhiên, không mang nghĩa;
  - xáo thứ tự lưu của thẻ và của cột phải bằng Fisher–Yates thuần; mục `locked` giữ nguyên vị trí.
- Không có luật kiểu "không bao giờ lưu đúng thứ tự", vì chính luật đó làm lộ đáp án: với câu 2 thẻ, thứ tự lưu sẽ luôn là ngược của đáp án. Từ Bản 3, người học chỉ nhận thẻ theo hoán vị riêng của bài làm (`hoan_vi`), không bao giờ nhận thứ tự lưu.
- Câu một đáp án và nhiều đáp án giữ nguyên, vì thứ tự lựa chọn là của người dạy và id không chỉ ra đáp án. Bản 3 còn xáo thêm theo từng bài làm (mục 7.5).
- Cột `de_bai` là bản sao của `noi_dung.stem`, dùng để tìm kiếm. Cột này dùng collation `utf8mb4_unicode_ci` nên tìm không phân biệt hoa thường và dấu.
- Ngân hàng của môn dùng chung cho mọi người dạy; chỉ người tạo hoặc quản trị viên mới sửa, xóa được.
- Câu đã nằm trong một đề thì không sửa được (409 `QUESTION_IN_USE`), nhưng vẫn xóa mềm được.
- Trùng nội dung (sau khi chuẩn hóa) với câu còn hoạt động của cùng môn thì trả 409 `DUPLICATE_QUESTION` kèm câu bị trùng. Gửi lại với `force: true` để vẫn thêm.
- Xóa là xóa mềm (đặt `xoa_luc`) và ghi `NHAT_KY` (`question.delete`) trong cùng transaction.
- Phía giao diện: `QuestionView` là Factory chọn component xem trước theo loại câu; trình soạn dựng phần xem trước từ đúng phần mà người học sẽ nhận.
- **Nhập danh sách (US-15):** `POST /api/classes/:id/members/import` nhận nguyên file `.xlsx` (tối đa 2 MB, 1000 dòng). Trả số người đã thêm, số tài khoản chờ kích hoạt mới tạo, số người đã có trong lớp, và các hàng lỗi kèm số hàng. `POST /api/classes/:id/members/home-class` thêm cả lớp gốc. `GET /api/home-classes` cho người dạy và quản trị viên. Tài khoản chờ kích hoạt: xem ADR 0008.

Nhập đề và bản nháp (US-43 đến US-45, module `server/src/imports/`):

- Mọi nguồn (dán, Word, Excel/CSV, sau này AI) thành một `BAN_NHAP`; không có câu hỏi hay đề nào được tạo trước khi người dạy bấm "Tạo đề".
- `ban_nhap.du_lieu_goc` giữ bản gốc theo dòng: văn bản dán, chữ của file Word, hoặc mỗi hàng Excel một dòng (các ô cách nhau bằng tab), nên số dòng/hàng của lỗi trỏ đúng vào bản gốc ở cột trái của G4.
- `ban_nhap.loi` giữ cả lỗi của bộ đọc (điểm không phải số, cặp nối không đọc được…), những lỗi mà quy tắc chung không thấy vì bộ đọc đã thay giá trị mặc định. Khi lưu lại (`PATCH`), câu không đổi giữ nguyên lỗi cũ, câu đã sửa được kiểm tra lại; "Tạo đề" từ chối (409 `DRAFT_HAS_ERRORS`) khi còn bất kỳ lỗi nào.
- "Tạo đề" chạy trong một giao dịch có khóa dòng `ban_nhap`: tạo `CAU_HOI` (nguồn `nhap_file`, hoặc `ai`), tạo `DE_THI` ở trạng thái `san_sang` (người dạy vừa xem từng câu) rồi đóng bản nháp. Bấm hai lần cùng lúc chỉ tạo một đề.
- Bản nháp thuộc người tạo; quản trị viên cũng mở và tạo đề được, như với đề thi (khi đó đề và câu hỏi ghi người tạo là quản trị viên).

Mọi `/api/auth/*` đi qua `server/src/auth/auth.gateway.ts` (chuẩn hóa định danh, đếm lần sai theo tài khoản, lỗi tiếng Việt); xem ADR 0006.

### 9.2 Socket.IO

Xác thực bằng phiên đăng nhập khi bắt tay.

| Sự kiện | Hướng | Dữ liệu |
|---|---|---|
| `attempt:join` | người học → máy chủ | `{ attemptId }` (vào phòng `attempt:<id>`) |
| `proctor:event` | người học → máy chủ | `{ attemptId, type, at, details? }`; trình duyệt gửi 04, 05, 07, 08, 09, 10 (điện thoại 05, 10), camera gửi 01 đến 03 ở Bản 5; không có 06. `at` là giờ thiết bị, chỉ để lưu; máy chủ ghi theo giờ của mình. Trả lời (ack) `{ kept, violationId? }`: mã vi phạm để trang gửi ảnh bằng chứng (US-39), không bao giờ mang số đếm |
| `attempt:heartbeat` | người học → máy chủ | `{ attemptId }` mỗi 10 giây (Bản 5 thêm `cameraOn`, `faces`); máy chủ lưu `lan_tin_hieu_cuoi`, quá 30 giây không có thì vòng nền đặt `mat_tin_hieu_luc` |
| `attempt:violation` | máy chủ → người học | `{ attemptId, violationId, type, level, count, reason, at }`; ảnh tới sau, trang hỏi `GET /api/evidence/:vid` |
| `attempt:updated` | máy chủ → người học | `{ status, count, deadline }` (sau gỡ vi phạm, mở lại, cộng phút, bị dừng) |
| `monitor:join` | người dạy → máy chủ | `{ sessionId }` (vào phòng `session:<id>` sau khi kiểm tra quyền; trả `{ ok }`; trang vào lại phòng sau mỗi lần kết nối lại). `monitor:leave` khi rời trang |
| `monitor:event` | máy chủ → người dạy | `{ sessionId, kind, attemptId, learnerId, at, type?, level?, count?, reason? }`, `kind` là `violation`, `stopped`, `started`, `submitted`, `signal_lost`, `updated`. Chỉ có mã; tên lấy từ ảnh chụp trạng thái `GET /api/sessions/:id/monitor`, trang tải lại ảnh chụp sau mỗi sự kiện và 15 giây một lần |
| `notification:new` | máy chủ → người dùng | thông báo trong web |

Độ trễ từ lúc phát hiện tới lúc hiện ở trang người dạy phải **dưới 2 giây**; ghi thời điểm phát hiện và hiển thị theo giờ máy chủ để đo.

## 10. Triển khai

| Môi trường | Thành phần |
|---|---|
| Phát triển (Docker) | `docker-compose.yml`: `db` (MySQL 8.4), `mailpit`, `server`, `client` chạy dev. **Chưa kiểm thử** |
| Sản xuất (Bản 7) | `docker-compose.prod.yml`: `db`, `server` (chạy `prisma migrate deploy` khi khởi động), `web` dùng Caddy phục vụ client tĩnh (HTTPS tự động, chuyển tiếp `/api` và `/socket.io`, bật WebSocket); volume cho `uploads/` và dữ liệu MySQL |

```mermaid
flowchart LR
  U["Trình duyệt"] -- "HTTPS" --> CD["Caddy<br/>(chứng chỉ tự động)"]
  CD -- "file tĩnh" --> ST["client/dist"]
  CD -- "/api, /socket.io" --> SV["server (Node.js)"]
  SV --> DB[("MySQL 8<br/>volume")]
  SV --> UP[("uploads/<br/>volume")]
```

## 11. Quyết định thiết kế

Xem `docs/decisions/`. Mỗi chỗ đặc tả chưa nói rõ được ghi thành một ADR ngắn.
