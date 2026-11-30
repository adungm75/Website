import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_SIDE,
  proctorAckSchema,
  type ProctorType,
} from '@app/shared';

/** The size a frame is drawn at for its photo: at most 640 px on the longer side. */
export function scaledSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, EVIDENCE_MAX_SIDE / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** JPEG qualities tried in turn until the photo weighs at most 100 KB. */
const QUALITIES = [0.8, 0.6, 0.45, 0.3];

/** @returns the first encoding under 100 KB, or null when none is. */
export async function fitJpeg(encode: (quality: number) => Promise<Blob | null>) {
  for (const quality of QUALITIES) {
    const photo = await encode(quality);
    if (!photo) return null;
    if (photo.size <= EVIDENCE_MAX_BYTES) return photo;
  }
  return null;
}

export interface ProctorEventMessage {
  attemptId: string;
  type: ProctorType;
  at: string;
  details?: Record<string, string>;
}

/** The server refused a photo (`status`); 4xx is final, anything else may be tried again. */
export class EvidenceUploadError extends Error {
  constructor(readonly status: number) {
    super(`Evidence upload failed: ${status}`);
  }
}

/** What `EvidenceSender` needs: the socket's answer, and the HTTP upload. */
export interface EvidencePorts {
  request(event: 'proctor:event', payload: ProctorEventMessage): Promise<unknown>;
  upload(attemptId: string, violationId: string, photo: Blob): Promise<void>;
}

/**
 * Sends a proctoring event and, when the camera is on, the photo taken at that moment (US-39):
 * the server answers with the violation the event went into, and the photo goes to it over
 * HTTP. One photo per violation; it is encoded only then. An upload lost to the network or a
 * server error is tried again with the next event of the same violation; a refusal is not. Nothing here throws: proctoring never interrupts the exam.
 */
export class EvidenceSender {
  private readonly sent = new Set<string>();

  constructor(private readonly ports: EvidencePorts) {}

  /** @returns the violation the event went into, or null when it was not kept. */
  async report(
    event: ProctorEventMessage,
    /** Encodes the photo taken at the event: called only when the violation still needs one. */
    photo: (() => Promise<Blob | null>) | null,
  ): Promise<string | null> {
    let answer: unknown;
    try {
      answer = await this.ports.request('proctor:event', event);
    } catch {
      return null;
    }
    const ack = proctorAckSchema.safeParse(answer);
    if (!ack.success || !ack.data.kept || !ack.data.violationId) return null;
    const { violationId } = ack.data;
    if (!photo || this.sent.has(violationId)) return violationId;
    this.sent.add(violationId);
    try {
      const blob = await photo();
      if (!blob) {
        this.sent.delete(violationId);
        return violationId;
      }
      await this.ports.upload(event.attemptId, violationId, blob);
    } catch (error) {
      // Refused for good (already has one, too late, not allowed): not sent again.
      const final =
        error instanceof EvidenceUploadError && error.status >= 400 && error.status < 500;
      if (!final) this.sent.delete(violationId);
    }
    return violationId;
  }
}
