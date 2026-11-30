import {
  CONSENT_VERSION,
  needsParentConsent,
  PARENT_LINK_DAYS,
  type ConsentState,
  type ConsentStatus,
  type ParentLink,
  type ParentStatus,
} from '@app/shared';
import { createHash, randomBytes } from 'node:crypto';
import type { SchoolSettings } from '../academic/academic.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { Mailer } from '../notify/mailer';
import type { ConsentRepository, ConsentRow, ParentRow } from './consent.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** What the exam needs to know of a learner's consent (US-40, US-41), read once. */
export interface ExamConsent {
  /** The learner's own consent. */
  state: ConsentState;
  /** When the consent that lets the camera run was given, or null: the camera stays off. */
  cameraConsentAt: Date | null;
  /** Under 16 without a parent's consent: the camera stays off (US-41 criterion 3). */
  parentNeeded: boolean;
  /** A high school without the learner's birth date: they must give it first (criterion 4). */
  birthDateNeeded: boolean;
}

export interface ConsentGate {
  forExam(learnerId: string): Promise<ExamConsent>;
}

/** Where the school's kind and time zone come from (AcademicService). */
export interface SchoolSettingsSource {
  getSchoolSettings(): Promise<SchoolSettings>;
}

const DAY_MS = 86_400_000;
/** Between two e-mails to a parent, so a learner cannot flood an inbox. */
const PARENT_MAIL_GAP_MS = 60_000;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Proctoring consent (US-40, US-41; section 8.10). A learner agrees on screen to the current
 * version of the text; a new version asks everyone again. Withdrawing turns the camera off from
 * the next exam: the learner already saw the text, so the exam goes on with the browser watched
 * only. A learner under 16 also needs a parent, who agrees through a link mailed to them
 * (7 days; only the token's hash is kept); until then the camera stays off.
 */
export class ConsentService implements ConsentGate {
  constructor(
    private readonly repository: ConsentRepository,
    private readonly school: SchoolSettingsSource,
    private readonly mailer: Mailer,
    /** Where the app is reached, for the link in the e-mail. */
    private readonly appUrl: string,
    private readonly clock: Clock,
  ) {}

  /** `GET /api/me/consent`. */
  async status(actor: Actor): Promise<ConsentStatus> {
    const row = await this.current(actor.id);
    return {
      version: CONSENT_VERSION,
      state: this.stateOfRow(row),
      grantedAt: row?.grantedAt?.toISOString() ?? null,
      withdrawnAt: row?.withdrawnAt?.toISOString() ?? null,
      parent: await this.parentStatus(actor.id),
    };
  }

  /** `POST /api/me/consent`: agrees to the version the learner read, which must be current. */
  async grant(actor: Actor, version: string): Promise<ConsentStatus> {
    if (version !== CONSENT_VERSION) {
      throw new AppError(
        409,
        'CONSENT_OUTDATED',
        'Nội dung đồng ý đã thay đổi. Hãy tải lại trang và đọc nội dung mới.',
      );
    }
    if (this.stateOfRow(await this.current(actor.id)) !== 'dong_y') {
      await this.repository.createOwn(actor.id, CONSENT_VERSION, this.clock.now());
    }
    return this.status(actor);
  }

  /** `POST /api/me/consent/withdraw`: the learner's own; a parent's consent stays on record. */
  async withdraw(actor: Actor): Promise<ConsentStatus> {
    await this.repository.withdrawOwn(actor.id, this.clock.now());
    return this.status(actor);
  }

  /** `POST /api/me/consent/parent` (US-41 criterion 1). */
  async requestParent(actor: Actor, email: string): Promise<ConsentStatus> {
    if (this.stateOfRow(await this.current(actor.id)) !== 'dong_y') {
      throw new AppError(409, 'CONSENT_REQUIRED', 'Bạn cần tự đồng ý trước khi nhờ phụ huynh.');
    }
    const learner = await this.repository.learnerOf(actor.id);
    if (!learner || !(await this.underSixteen(learner.birthDate))) {
      throw new AppError(409, 'PARENT_NOT_NEEDED', 'Bạn không cần đồng ý của phụ huynh.');
    }
    if (await this.repository.givenParent(actor.id, CONSENT_VERSION)) {
      throw new AppError(409, 'PARENT_ALREADY_AGREED', 'Phụ huynh của bạn đã đồng ý rồi.');
    }
    if (learner.email && learner.email.toLowerCase() === email) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
        { path: 'email', message: 'Đây là email của bạn. Hãy nhập email của phụ huynh.' },
      ]);
    }
    const now = this.clock.now();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + PARENT_LINK_DAYS * DAY_MS);
    // A request sent less than a minute ago expires after this.
    const tooRecent = new Date(expiresAt.getTime() - PARENT_MAIL_GAP_MS);
    const sent = await this.repository.replaceParentRequest(
      actor.id,
      { email, tokenHash: hashOf(token), expiresAt, version: CONSENT_VERSION },
      tooRecent,
    );
    if (!sent) {
      throw new AppError(429, 'TOO_MANY_REQUESTS', 'Vừa gửi thư xong. Hãy chờ 1 phút rồi gửi lại.');
    }
    const settings = await this.school.getSchoolSettings();
    const school = settings.schoolName ?? settings.systemName;
    await this.mailer.send({
      to: email,
      subject: `Xin đồng ý giám sát bài thi trực tuyến của ${learner.name}`,
      text: [
        'Kính gửi phụ huynh,',
        '',
        `${learner.name} (${school}) sắp làm bài thi trực tuyến có giám sát bằng camera. Vì học sinh dưới 16 tuổi, camera chỉ được bật khi có đồng ý của phụ huynh.`,
        '',
        'Xin mời phụ huynh đọc nội dung và xác nhận tại:',
        `${this.appUrl}/dong-y/${token}`,
        '',
        `Liên kết có hiệu lực tới ${expiresAt.toLocaleString('vi-VN', { timeZone: settings.timezone })}. Nếu không đồng ý, phụ huynh chỉ cần bỏ qua thư này: học sinh vẫn làm bài được, camera tắt.`,
      ].join('\n'),
    });
    return this.status(actor);
  }

  /** `POST /api/parent-consent/view`: what the parent's page shows (criterion 2). */
  async parentLink(token: string): Promise<ParentLink> {
    const row = await this.repository.parentByToken(hashOf(token));
    if (!row) return { state: 'het_han', learnerName: null, expiresAt: null };
    // A consent to an older text no longer lets the camera run: the link is spent.
    if (row.grantedAt) {
      return row.contentVersion === CONSENT_VERSION && !row.withdrawnAt
        ? { state: 'dong_y', learnerName: row.learnerName, expiresAt: null }
        : { state: 'het_han', learnerName: null, expiresAt: null };
    }
    if (!this.linkWorks(row)) return { state: 'het_han', learnerName: null, expiresAt: null };
    return {
      state: 'cho',
      learnerName: row.learnerName,
      expiresAt: row.tokenExpiresAt!.toISOString(),
    };
  }

  /** `POST /api/parent-consent/agree` (criterion 2). */
  async parentAgree(
    token: string,
    input: { name: string; relationship: string },
  ): Promise<ParentLink> {
    const row = await this.repository.parentByToken(hashOf(token));
    if (row?.grantedAt) {
      throw new AppError(409, 'ALREADY_AGREED', 'Phụ huynh đã xác nhận đồng ý qua liên kết này.');
    }
    if (!row || !this.linkWorks(row)) {
      throw new AppError(
        410,
        'LINK_EXPIRED',
        'Liên kết đã hết hạn hoặc không còn dùng được. Hãy nhờ học sinh gửi lại thư.',
      );
    }
    const now = this.clock.now();
    if (!(await this.repository.grantParent(row.id, { ...input, at: now }))) {
      // Agreed in another tab meanwhile, or replaced by a newer request (the row is gone).
      const again = await this.repository.parentByToken(hashOf(token));
      if (again?.grantedAt) {
        throw new AppError(409, 'ALREADY_AGREED', 'Phụ huynh đã xác nhận đồng ý qua liên kết này.');
      }
      throw new AppError(
        410,
        'LINK_EXPIRED',
        'Liên kết đã hết hạn hoặc không còn dùng được. Hãy nhờ học sinh gửi lại thư.',
      );
    }
    return { state: 'dong_y', learnerName: row.learnerName, expiresAt: null };
  }

  async forExam(learnerId: string): Promise<ExamConsent> {
    const row = await this.current(learnerId);
    const state = this.stateOfRow(row);
    const learner = await this.repository.learnerOf(learnerId);
    const settings = await this.school.getSchoolSettings();
    const birthDateNeeded = settings.schoolType === 'pho_thong' && !learner?.birthDate;
    const minor = await this.underSixteen(learner?.birthDate ?? null);
    const parent = minor ? await this.parentConsent(learnerId) : null;
    const parentNeeded = minor && !parent;
    const cameraConsentAt =
      state !== 'dong_y' || parentNeeded
        ? null
        : new Date(Math.max(row!.grantedAt!.getTime(), parent?.grantedAt?.getTime() ?? 0));
    return { state, cameraConsentAt, parentNeeded, birthDateNeeded };
  }

  private async parentStatus(learnerId: string): Promise<ParentStatus> {
    const learner = await this.repository.learnerOf(learnerId);
    const none = { email: null, expiresAt: null, granterName: null, grantedAt: null };
    if (!(await this.underSixteen(learner?.birthDate ?? null))) {
      return { state: 'khong_can', ...none };
    }
    const given = await this.repository.givenParent(learnerId, CONSENT_VERSION);
    if (given) {
      return {
        state: 'dong_y',
        email: given.granterEmail,
        expiresAt: null,
        granterName: given.granterName,
        grantedAt: given.grantedAt!.toISOString(),
      };
    }
    const pending = await this.repository.pendingParent(learnerId);
    if (pending && this.linkWorks(pending)) {
      return {
        state: 'cho',
        ...none,
        email: pending.granterEmail,
        expiresAt: pending.tokenExpiresAt!.toISOString(),
      };
    }
    return { state: 'chua_gui', ...none };
  }

  /** A parent's consent in force for the current text, or null. */
  private parentConsent(learnerId: string): Promise<ParentRow | null> {
    return this.repository.givenParent(learnerId, CONSENT_VERSION);
  }

  private linkWorks(row: ParentRow): boolean {
    return (
      row.contentVersion === CONSENT_VERSION &&
      row.tokenExpiresAt !== null &&
      row.tokenExpiresAt > this.clock.now()
    );
  }

  private async underSixteen(birthDate: Date | null): Promise<boolean> {
    if (!birthDate) return false;
    const { timezone } = await this.school.getSchoolSettings();
    return needsParentConsent(birthDate.toISOString().slice(0, 10), this.clock.now(), timezone);
  }

  /** The learner's latest own consent, if it is of the current version. */
  private async current(learnerId: string): Promise<ConsentRow | null> {
    const row = await this.repository.latestOwn(learnerId);
    return row?.contentVersion === CONSENT_VERSION ? row : null;
  }

  private stateOfRow(row: ConsentRow | null): ConsentState {
    if (!row) return 'chua';
    return row.withdrawnAt ? 'da_rut' : 'dong_y';
  }
}
