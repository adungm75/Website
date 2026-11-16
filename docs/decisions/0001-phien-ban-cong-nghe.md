# ADR 0001: Phiên bản công nghệ

- Ngày: 16/11/2026
- Trạng thái: Chấp nhận

## Bối cảnh

`HUONG_DAN_XAY_DUNG.md` mục 3.1 nêu công nghệ nhưng không ghim phiên bản (trừ Node.js 22 LTS, React 18+, MySQL 8). Lúc khởi tạo, bản mới nhất trên npm của vài thư viện không dùng chung được với nhau.

## Quyết định

| Thành phần | Phiên bản | Lý do |
|---|---|---|
| Node.js | 22 LTS (≥ 22.22) | Theo đặc tả; React Router 8 yêu cầu ≥ 22.22 |
| TypeScript | **6.0.x**, không dùng 7.x | `typescript-eslint` 8 chỉ hỗ trợ `typescript < 6.1` |
| Prisma | **7.10.x**, không dùng 8.0-rc | Better Auth khai báo peer `prisma ^5 \|\| ^6 \|\| ^7`; bản 8 mới là RC |
| MySQL | 8.4 LTS | Dòng 8.0 đã hết hỗ trợ; 8.4 là bản LTS của nhánh 8 |
| React, React Router | 19, 8 | Bản ổn định mới nhất, đạt yêu cầu "React 18+" |
| Vite, Vitest | 8, 5 | Bản mới nhất, tương thích nhau |
| Tailwind CSS, shadcn/ui | 4, style `radix-vega` | Cấu hình bằng CSS (`@theme`), hợp với token dạng biến CSS; nền Radix UI theo đặc tả |
| ESLint | 10 (flat config) | Bản mới nhất, các plugin đang dùng đều hỗ trợ |
| Zod | 4 | Có sẵn bộ thông báo tiếng Việt và `z.toJSONSchema()` cho đầu ra AI |
| Express | 5 | Tự chuyển lỗi của handler `async` tới middleware lỗi |

Chi tiết cài đặt đi kèm:

- Prisma 7 dùng generator `prisma-client` (sinh mã vào `server/src/generated/prisma`, không commit) và driver adapter `@prisma/adapter-mariadb`. Kết nối bật `allowPublicKeyRetrieval` vì MySQL 8 đăng nhập bằng `caching_sha2_password`.
- Máy chủ chạy bằng `tsx` khi phát triển (`node --watch --import tsx`) và đóng gói thành một file bằng esbuild cho production. Không dùng `tsx watch`: lệnh này treo khi stdin là một pipe mở, đúng trường hợp chạy qua `concurrently` và Playwright.
- Gói `shared` xuất thẳng mã TypeScript, không build riêng: Vite, tsx, Vitest và esbuild đều đọc được.
- Thành phần shadcn/ui được chép vào repo; file CSS tiện ích của shadcn cũng chép vào `client/src/styles/shadcn.css` để không phải phụ thuộc gói CLI `shadcn`.

## Hệ quả

- Khi `typescript-eslint` hỗ trợ TypeScript 7 và Better Auth hỗ trợ Prisma 8 thì nâng cấp được; lockfile giữ phiên bản cố định cho tới lúc đó.
- Mã Prisma sinh ra phải được tạo lại sau khi cài đặt (`postinstall` chạy `prisma generate`).
