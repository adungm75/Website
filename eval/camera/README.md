# Bộ video đánh giá AI camera

Thư mục này chứa video có nhãn để đo độ chính xác của AI camera (US-42). **Video là dữ liệu cá nhân: không commit.** `.gitignore` chỉ giữ lại file này và `labels.example.json`.

## Chuẩn bị

1. Quay video 1–2 phút, mỗi người được quay ký giấy đồng ý. Nên có nhiều điều kiện: ánh sáng tốt, ánh sáng yếu, đeo kính, camera laptop, camera điện thoại.
2. Mỗi video có cả lúc ngồi làm bài bình thường (để đo báo động giả) và các hành vi cần phát hiện:
   - 01: rời khỏi khung hình hoặc che camera hơn 3 giây;
   - 02: có người thứ hai vào khung hình ít nhất 1 giây;
   - 03: quay đầu sang bên hơn 35° quá 3 giây (chỉ máy tính).
3. Chép video vào thư mục này. Nên dùng WebM (VP8/VP9): Chromium của Playwright không phát được H.264. Muốn dùng MP4 thì đặt `EVAL_BROWSER=chrome` để dùng Google Chrome đã cài.
4. Ghi nhãn vào `labels.json` theo mẫu `labels.example.json`. `start` và `end` là số giây tính từ đầu video, đánh dấu cả khoảng thời gian có hành vi. `device` là `may_tinh` (mặc định) hoặc `dien_thoai`.

## Chạy

```
npm run eval:camera                      # dùng eval/camera
npm run eval:camera -- --dir D:\video    # thư mục khác
npm run eval:camera -- --demo            # thử công cụ bằng một video xám tự tạo
```

Công cụ chạy đúng mô hình và quy tắc của trang thi trên từng khung hình (5 khung/giây video với máy tính, 2 với điện thoại), rồi in theo từng điều kiện:

- **Báo động giả** = FP/(TP+FP): trong những lần hệ thống báo, bao nhiêu lần là nhầm.
- **Bỏ sót** = FN/(TP+FN): trong những hành vi có thật, bao nhiêu lần không được báo.

Một lần báo được tính là đúng nếu cùng loại và rơi vào khoảng có nhãn (hoặc chậm tối đa 2 giây sau khi khoảng kết thúc). Nhiều lần báo trong cùng một khoảng chỉ tính một lần đúng.

Nếu báo động giả của 01 hoặc 03 vượt 10%, hãy đề xuất bỏ chúng khỏi các loại được tính mặc định (`countedTypes` trong `packages/shared/src/sessions.ts`), như đã chốt ở `docs/srs.md` mục 8.
