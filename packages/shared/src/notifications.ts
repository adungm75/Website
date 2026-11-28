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
