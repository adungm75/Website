import { DEFAULT_TIMEZONE } from '@app/shared';
import type { ObservedAttempt } from '../attempts/attempt-observer';
import type { ClassesService } from '../classes/classes.service';
import type { Logger } from '../common/logger';
import type { SessionsService } from '../exams/sessions.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PushService } from '../push/push.service';

/** A red alert (level 3) or a stop (level 4) the teacher of the class must hear of. */
export interface RedAlerts {
  raise(attempt: ObservedAttempt, alert: { level: number; reason: string; at: Date }): void;
}

const clock = new Intl.DateTimeFormat('vi-VN', {
  timeZone: DEFAULT_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * US-37 criterion 1 (section 8.8, 10.8): a notice in the web (the bell, also when G8 is not
 * open) and a Web Push to the teacher's devices, even with the browser closed. Without VAPID
 * keys only the notice in the web goes out. Sent after the violation is stored, without making
 * the learner's event wait; a failure is logged and the alert is still on G8.
 */
export class TeacherAlerts implements RedAlerts {
  constructor(
    private readonly sessions: SessionsService,
    private readonly classes: ClassesService,
    private readonly notifications: NotificationsService,
    private readonly push: PushService,
    private readonly logger: Logger,
  ) {}

  raise(attempt: ObservedAttempt, alert: { level: number; reason: string; at: Date }): void {
    this.send(attempt, alert).catch((error: unknown) => {
      this.logger.warn({ err: error, attemptId: attempt.id }, 'a red alert could not be sent');
    });
  }

  private async send(
    attempt: ObservedAttempt,
    alert: { level: number; reason: string; at: Date },
  ): Promise<void> {
    const session = await this.sessions.ofAttempt(attempt.examSessionId);
    const { teacherId, learnerName } = await this.classes.alertTargets(
      session.classroomId,
      attempt.learnerId,
    );
    const stopped = alert.level >= 4;
    const name = learnerName ?? 'Người học';
    const time = clock.format(alert.at);
    const title = `${stopped ? 'Dừng bài' : 'Báo đỏ'} · ${name}`;
    const body = stopped
      ? `${alert.reason} lúc ${time}, bài đã dừng ở lần vi phạm thứ 4. Chạm để xem.`
      : `${alert.reason} lúc ${time}, vi phạm 3/3. Chạm để xem.`;
    const url = `/gv/ca-thi/${session.id}/giam-sat`;
    await this.notifications.notify([{ id: teacherId, email: null }], {
      type: stopped ? 'monitor.stopped' : 'monitor.red_alert',
      title,
      body,
      link: url,
    });
    await this.push.sendTo([teacherId], { title, body, url, tag: `attempt:${attempt.id}` });
  }
}
