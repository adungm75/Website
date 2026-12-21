import { examTab } from '@/lib/exam-tab';
import { HEARTBEAT_SECONDS, type AttemptView, type ProctorType } from '@app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { realtime } from '@/lib/realtime';
import { BrowserEventCollector, mobileWindowReduced } from './browser-events';
import { EvidenceSender, EvidenceUploadError } from './camera/evidence';

type Watched = Pick<AttemptView, 'id' | 'device' | 'proctoring'>;

/** What the proctoring needs from the camera, when the session uses it (US-38, US-39). */
export interface ProctoringCamera {
  /** Sent with each heartbeat. */
  state(): { cameraOn: boolean; faces?: number };
  /** A photo of this moment for a violation, encoded when called; null without a picture. */
  snapshot(): (() => Promise<Blob | null>) | null;
}

/** An event waits this long for the server's answer before its photo is given up. */
const ACK_TIMEOUT_MS = 30_000;

/** The browser behind `EvidenceSender`: the socket, and a bare JPEG body over HTTP. */
function browserEvidence(): EvidenceSender {
  return new EvidenceSender({
    request: (event, payload) =>
      realtime().request(event, { ...payload, tab: examTab }, ACK_TIMEOUT_MS),
    upload: async (attemptId, violationId, photo) => {
      const response = await fetch(
        `/api/attempts/${encodeURIComponent(attemptId)}/violations/${encodeURIComponent(violationId)}/evidence`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg', 'X-Exam-Tab': examTab },
          body: photo,
          credentials: 'same-origin',
        },
      );
      if (!response.ok) throw new EvidenceUploadError(response.status);
    },
  });
}

/**
 * While the attempt is being worked on (US-31): a heartbeat at once and every 10 seconds, and,
 * when the session proctors, every browser event sent to the server as it happens. The device's
 * time goes with each event only for the record; the server dates it by its own clock. With the
 * camera on, each event takes a photo of that moment for its violation (US-39).
 * @returns how the camera reports its own events (01 to 03) the same way.
 */
export function useProctoring(
  attempt: Watched,
  active: boolean,
  onReport?: () => void,
  camera?: ProctoringCamera,
): (type: ProctorType, details?: Record<string, string>) => void {
  const { id, device } = attempt;
  const watching = active && attempt.proctoring.enabled;
  const reported = useRef(onReport);
  const cameraRef = useRef(camera);
  const [evidence] = useState(browserEvidence);
  useEffect(() => {
    reported.current = onReport;
    cameraRef.current = camera;
  });

  const report = useCallback(
    (type: ProctorType, details?: Record<string, string>) => {
      void evidence.report(
        { attemptId: id, type, at: new Date().toISOString(), ...(details ? { details } : {}) },
        cameraRef.current?.snapshot() ?? null,
      );
      reported.current?.();
    },
    [evidence, id],
  );

  useEffect(() => {
    if (!active) return;
    // Volatile: a heartbeat held through a network loss says nothing once it arrives late.
    const beat = () =>
      realtime().emitVolatile('attempt:heartbeat', {
        attemptId: id,
        tab: examTab,
        ...cameraRef.current?.state(),
      });
    beat();
    const timer = window.setInterval(beat, HEARTBEAT_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [id, active]);

  useEffect(() => {
    if (!watching) return;
    const collector = new BrowserEventCollector(window, document, device, report);
    collector.start();
    return () => collector.stop();
  }, [device, watching, report]);

  return report;
}

/**
 * Full screen when the session asks for it (US-31 criterion 3). A browser lets a
 * page enter it only on a click, so the page asks with a button, and again after leaving it.
 */
export function useFullscreen(attempt: Watched, active: boolean) {
  const required = active && attempt.proctoring.enabled && attempt.proctoring.fullscreen;
  const [failed, setFailed] = useState(false);
  const [inFullscreen, setInFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [left, setLeft] = useState(false);
  const wasIn = useRef(inFullscreen);

  useEffect(() => {
    if (!required) return;
    const onChange = () => {
      const now = Boolean(document.fullscreenElement);
      if (wasIn.current && !now) setLeft(true);
      wasIn.current = now;
      setInFullscreen(now);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [required]);

  return {
    /** The page should ask now. */
    asking: required && !inFullscreen,
    failed,
    /** The learner was in full screen and left it. */
    left,
    enter: () => {
      setFailed(false);
      if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen)
        return setFailed(true);
      void document.documentElement.requestFullscreen().catch(() => setFailed(true));
    },
  };
}

/** Hide immediately on loss of focus. Only persistent window reduction is a reportable signal. */
export function useMobileGuard(
  active: boolean,
  report: (type: ProctorType, details?: Record<string, string>) => void,
) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    let blurred = false;
    let reported = false;
    let lastExit = -Infinity;
    const check = () => {
      window.clearTimeout(timer);
      const reduced = mobileWindowReduced();
      setBlocked(reduced || blurred || document.hidden);
      if (!reduced) {
        reported = false;
        return;
      }
      timer = window.setTimeout(() => {
        if (!mobileWindowReduced()) {
          check();
          return;
        }
        if (!reported && !document.hidden && performance.now() - lastExit > 3000) {
          report('05', { reason: 'reduced_window' });
        }
        reported = true;
      }, 1200);
    };
    const blur = () => {
      blurred = true;
      check();
    };
    const focus = () => {
      blurred = false;
      check();
    };
    const exit = () => {
      if (!document.fullscreenElement) lastExit = performance.now();
      check();
    };
    check();
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    window.addEventListener('resize', check);
    document.addEventListener('fullscreenchange', exit);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
      window.removeEventListener('resize', check);
      document.removeEventListener('fullscreenchange', exit);
      document.removeEventListener('visibilitychange', check);
    };
  }, [active, report]);
  return active && blocked;
}
