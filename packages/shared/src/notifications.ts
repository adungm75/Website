import { z } from 'zod';

/** A path inside the web app: one leading `/`, not `//` (which would be another host). */
export const INTERNAL_PATH = /^\/(?!\/)/;

/** `THONG_BAO`: one in-web notification (section 8.13). */
export const notificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  /** A path of the web app to open, such as `/lich-thi`; never a link to another site. */
  link: z.string().regex(INTERNAL_PATH).nullable(),
  read: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type NotificationView = z.infer<typeof notificationSchema>;

/** `GET /api/notifications`: the newest first. */
export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

/** `POST /api/notifications/read`: the given ones, or all when `ids` is left out. */
export const markReadSchema = z.object({
  ids: z.array(z.string().min(1)).max(100).optional(),
});
export type MarkReadInput = z.input<typeof markReadSchema>;

/** Socket.IO event carrying a new notification to its recipient (section 9.2). */
export const NOTIFICATION_EVENT = 'notification:new';

/** `GET /api/push/config` (US-37): push is off when the server has no VAPID keys. */
export const pushConfigSchema = z.object({
  enabled: z.boolean(),
  publicKey: z.string().nullable(),
});
export type PushConfig = z.infer<typeof pushConfigSchema>;

/**
 * The push services of the browsers in use: the server posts to an endpoint at every red
 * alert, so it must never be an address of our own network (or anyone's).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];
export const isPushEndpoint = (endpoint: string): boolean => {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
};

/** `POST /api/push/subscriptions`: what `PushSubscription.toJSON()` gives. */
export const pushSubscriptionSchema = z.object({
  endpoint: z
    .url({ protocol: /^https$/, error: 'Địa chỉ đăng ký không hợp lệ.' })
    .max(512, 'Địa chỉ đăng ký quá dài.')
    .refine(isPushEndpoint, 'Địa chỉ đăng ký không thuộc dịch vụ thông báo đẩy nào được hỗ trợ.'),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** `DELETE /api/push/subscriptions` */
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().min(1).max(512) });
