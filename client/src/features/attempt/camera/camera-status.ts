import type { CameraStatus } from './camera-monitor';

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';

/** The line under the camera's title (sections 10.5, 10.6). */
export function describeCamera(status: CameraStatus | null): { text: string; tone: Tone } {
  if (!status) return { text: 'Camera tắt', tone: 'neutral' };
  switch (status.kind) {
    case 'starting':
      return { text: 'Đang mở camera…', tone: 'neutral' };
    case 'running': {
      if (status.faces === null) return { text: 'Đang khởi động AI camera…', tone: 'neutral' };
      const text = status.faces === 0 ? 'Không thấy khuôn mặt' : `Thấy ${status.faces} khuôn mặt`;
      if (status.phone)
        return { text: `${text} · Có thể có điện thoại trong khung hình`, tone: 'warn' };
      return { text, tone: status.faces === 1 ? 'ok' : 'warn' };
    }
    case 'model_failed':
      return {
        text: 'Camera đang bật nhưng AI camera không chạy được trên trình duyệt này',
        tone: 'warn',
      };
    case 'denied':
      return {
        text: 'Bạn chưa cho phép dùng camera. Hãy cho phép camera cho trang này trong cài đặt của trình duyệt rồi thử lại.',
        tone: 'bad',
      };
    case 'unavailable':
      return { text: 'Không tìm thấy camera trên thiết bị này', tone: 'bad' };
    case 'stopped':
      return { text: 'Camera đã tắt', tone: 'bad' };
  }
}

export const PRIVACY_NOTE =
  'Hình chỉ được xử lý trên máy này; hệ thống chỉ lưu ảnh khi có vi phạm.';

/** The camera gives no picture and asking again may help (permission, unplugged camera). */
export function cameraFailed(status: CameraStatus | null): boolean {
  return status?.kind === 'denied' || status?.kind === 'unavailable' || status?.kind === 'stopped';
}

/** Whether the camera is giving a picture (the AI may still be loading or unavailable). */
export function cameraWorking(status: CameraStatus | null): boolean {
  return status?.kind === 'running' || status?.kind === 'model_failed';
}
