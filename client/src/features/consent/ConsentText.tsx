import { useTerms } from '@/lib/school-config';

/**
 * What the learner agrees to (US-40 criterion 1; section 8.10). When this text changes, change
 * `CONSENT_VERSION` in `packages/shared/src/consent.ts` too, so everyone is asked again.
 */
export function ConsentText() {
  const { teacher } = useTerms();
  const items: [string, string][] = [
    [
      'Mục đích',
      'Giám sát để bài thi trực tuyến công bằng: hệ thống ghi nhận các hành vi có thể là gian lận và cảnh báo bạn trước khi dừng bài.',
    ],
    [
      'Dữ liệu được thu',
      'Các sự kiện của trình duyệt trong lúc làm bài (rời trang, chuyển tab, thoát toàn màn hình…). Khi ca thi dùng camera: số khuôn mặt và hướng đầu được tính ngay trên máy của bạn; hệ thống chỉ lưu một ảnh khi có vi phạm.',
    ],
    [
      'Ai được xem',
      `${teacher} của lớp và chính bạn. Quản trị viên của hệ thống xem được khi cần giải quyết khiếu nại.`,
    ],
    [
      'Thời hạn lưu',
      'Tới hết học kì. Khi học kì kết thúc, ảnh vi phạm tự bị xóa; điểm và lịch sử làm bài vẫn được giữ.',
    ],
    [
      'AI chạy trên máy của bạn',
      'Camera được xử lý bằng thư viện MediaPipe của Google ngay trong trình duyệt, hình ảnh không được gửi đi. Thư viện này có gửi cho Google số liệu về hiệu năng và mức sử dụng (không có hình ảnh).',
    ],
    [
      'Rút lại đồng ý',
      'Bạn rút lại được bất cứ lúc nào ở trang Tài khoản. Từ ca thi sau, camera sẽ tắt; trình duyệt vẫn được giám sát.',
    ],
  ];
  return (
    <dl className="flex flex-col gap-3">
      {items.map(([term, text]) => (
        <div key={term}>
          <dt className="font-medium">{term}</dt>
          <dd className="text-[15px] text-subtle">{text}</dd>
        </div>
      ))}
    </dl>
  );
}
