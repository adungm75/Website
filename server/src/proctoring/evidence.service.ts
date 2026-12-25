import {
  EVIDENCE_LINK_MINUTES,
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_SIDE,
  EVIDENCE_UPLOAD_SECONDS,
  type EvidenceLink,
} from '@app/shared';
import { examKey, type AttemptsService } from '../attempts/attempts.service';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { SessionsService } from '../exams/sessions.service';
import type { EvidenceStore } from './evidence-store';
import { readJpegSize } from './jpeg';
import type { ProctoringRepository } from './proctoring.repository';
import type { UrlSigner } from './url-signer';

type Actor = Pick<SessionUser, 'id' | 'role'>;

const noPhoto = () => new AppError(404, 'NOT_FOUND', 'Vi phạm này không có ảnh bằng chứng.');

/**
 * Evidence photos (US-39; sections 8.9, 8.10). The exam page sends one JPEG for a violation it
 * was told about; only the learner and the teachers of the class see it, through a link that
 * works for 10 minutes. The photo is checked before it is kept: a JPEG, at most 640 px and
 * 100 KB, sent within 2 minutes of the violation, and only the first one is kept.
 */
export class EvidenceService {
  constructor(
    private readonly repository: ProctoringRepository,
    private readonly attempts: AttemptsService,
    private readonly sessions: SessionsService,
    private readonly store: EvidenceStore,
    private readonly signer: UrlSigner,
    private readonly clock: Clock,
  ) {}

  /** `POST /api/attempts/:id/violations/:vid/evidence`. */
  async upload(
    actor: Actor,
    attemptId: string,
    violationId: string,
    bytes: Buffer,
    tab?: string,
  ): Promise<void> {
    const attempt = await this.attempts.requireOwn(actor, attemptId);
    if (attempt.activeKey !== examKey(actor, tab))
      throw new AppError(409, 'ATTEMPT_MOVED', 'Phiên làm bài đã kết thúc.');
    // US-40: no consent to the camera when the attempt started, no photo.
    if (!attempt.consentAt) {
      throw new AppError(403, 'NO_CAMERA_CONSENT', 'Bài làm này không dùng camera.');
    }
    const violation = await this.repository.evidenceOf(violationId);
    if (!violation || violation.attemptId !== attemptId) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy vi phạm này.');
    }
    if (violation.evidencePath) {
      throw new AppError(409, 'EVIDENCE_EXISTS', 'Vi phạm này đã có ảnh bằng chứng.');
    }
    const age = this.clock.now().getTime() - violation.occurredAt.getTime();
    if (age > EVIDENCE_UPLOAD_SECONDS * 1000) {
      throw new AppError(409, 'EVIDENCE_LATE', 'Đã quá thời gian gửi ảnh cho vi phạm này.');
    }
    if (bytes.length > EVIDENCE_MAX_BYTES) {
      throw new AppError(413, 'IMAGE_TOO_LARGE', 'Ảnh bằng chứng tối đa 100 KB.');
    }
    const size = readJpegSize(bytes);
    if (!size) throw new AppError(400, 'INVALID_IMAGE', 'Ảnh bằng chứng phải là ảnh JPEG.');
    if (Math.max(size.width, size.height) > EVIDENCE_MAX_SIDE) {
      throw new AppError(400, 'INVALID_IMAGE', 'Ảnh bằng chứng tối đa 640 px mỗi chiều.');
    }
    const key = `${attemptId}/${violationId}.jpg`;
    // The row is claimed first: of two uploads at once, only the winner writes the file.
    if (!(await this.repository.setEvidence(violationId, key))) {
      throw new AppError(409, 'EVIDENCE_EXISTS', 'Vi phạm này đã có ảnh bằng chứng.');
    }
    try {
      await this.store.save(key, bytes);
    } catch (error) {
      await this.repository.clearEvidence(violationId);
      throw error;
    }
  }

  /** `GET /api/evidence/:vid`: a link to the photo, for the learner or a teacher of the class. */
  async link(actor: Actor, violationId: string): Promise<EvidenceLink> {
    const violation = await this.repository.evidenceOf(violationId);
    if (!violation) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy vi phạm này.');
    await this.mayView(actor, violation.attempt);
    if (!violation.evidencePath) throw noPhoto();
    const { exp, sig, expiresAt } = this.signer.sign(violationId, EVIDENCE_LINK_MINUTES * 60_000);
    const query = new URLSearchParams({ exp, sig });
    return {
      url: `/api/evidence/${encodeURIComponent(violationId)}/image?${query}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** `GET /api/evidence/:vid/image`: the photo, for whoever holds a link that has not expired. */
  async open(
    violationId: string,
    exp: string,
    sig: string,
  ): Promise<{ bytes: Buffer; maxAgeSeconds: number }> {
    if (!this.signer.verify(violationId, exp, sig)) {
      throw new AppError(403, 'LINK_EXPIRED', 'Đường dẫn ảnh đã hết hạn hoặc không hợp lệ.');
    }
    const violation = await this.repository.evidenceOf(violationId);
    const bytes = violation?.evidencePath ? await this.store.read(violation.evidencePath) : null;
    if (!bytes) throw noPhoto();
    // A browser may keep it only while the link works.
    const left = Math.floor((Number(exp) - this.clock.now().getTime()) / 1000);
    return { bytes, maxAgeSeconds: Math.max(0, left) };
  }

  /**
   * The background loop, once a day (US-42 criterion 1; section 8.10): the photos of terms that
   * have ended are deleted, file then path; the violations, scores and history stay. A photo
   * that fails is logged and tried again the next day. @returns how many were deleted.
   */
  async deleteOfEndedTerms(onError: (id: string, error: unknown) => void): Promise<number> {
    let deleted = 0;
    // Through the ids once: a photo that fails is not met again before the next day.
    let afterId: string | null = null;
    for (;;) {
      const batch = await this.repository.evidenceOfEndedTerms(200, afterId);
      for (const photo of batch) {
        try {
          await this.store.remove(photo.evidencePath);
          await this.repository.clearEvidence(photo.id);
          deleted += 1;
        } catch (error) {
          onError(photo.id, error);
        }
      }
      if (batch.length < 200) return deleted;
      afterId = batch.at(-1)!.id;
    }
  }

  /**
   * The photos of attempts that no longer exist (`DeletionService`). One that fails is reported
   * and the others go on.
   */
  async deleteOfAttempts(
    attemptIds: string[],
    onError: (attemptId: string, error: unknown) => void,
  ): Promise<void> {
    for (const id of attemptIds) {
      try {
        await this.store.removeAttempt(id);
      } catch (error) {
        onError(id, error);
      }
    }
  }

  /** The learner of the attempt; otherwise a teacher of the class or an administrator. */
  private async mayView(
    actor: Actor,
    attempt: { learnerId: string; examSessionId: string },
  ): Promise<void> {
    if (actor.id === attempt.learnerId) return;
    if (actor.role === 'nguoi_hoc') {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không được xem ảnh này.');
    }
    try {
      await this.sessions.get(actor, attempt.examSessionId);
    } catch (error) {
      if (error instanceof AppError && error.status === 403) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn không được xem ảnh này.');
      }
      throw error;
    }
  }
}
