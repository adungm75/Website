import { CONSENT_VERSION, type ConsentState, type ConsentStatus } from '@app/shared';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { ConsentRepository, ConsentRow } from './consent.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** What the exam needs to know of a learner's consent (US-40), read once. */
export interface ConsentGate {
  /**
   * `state` of the learner's own consent, and `cameraConsentAt`: when the consent that lets the
   * camera run was given, or null (the camera stays off).
   */
  forExam(learnerId: string): Promise<{ state: ConsentState; cameraConsentAt: Date | null }>;
}

/**
 * Proctoring consent (US-40; section 8.10). A learner agrees on screen to the current version of
 * the text; a new version asks everyone again. Withdrawing turns the camera off from the next
 * exam: the learner already saw the text, so the exam goes on with the browser watched only.
 */
export class ConsentService implements ConsentGate {
  constructor(
    private readonly repository: ConsentRepository,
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
    if ((await this.forExam(actor.id)).state !== 'dong_y') {
      await this.repository.createOwn(actor.id, CONSENT_VERSION, this.clock.now());
    }
    return this.status(actor);
  }

  /** `POST /api/me/consent/withdraw`. */
  async withdraw(actor: Actor): Promise<ConsentStatus> {
    await this.repository.withdrawAll(actor.id, this.clock.now());
    return this.status(actor);
  }

  async forExam(learnerId: string): Promise<{ state: ConsentState; cameraConsentAt: Date | null }> {
    const row = await this.current(learnerId);
    const state = this.stateOfRow(row);
    return { state, cameraConsentAt: state === 'dong_y' ? row!.grantedAt : null };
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
