import { HEARTBEAT_SECONDS, type AttemptView, type ProctorType } from '@app/shared';
import { useEffect, useRef, useState } from 'react';
import { realtime } from '@/lib/realtime';
import { BrowserEventCollector } from './browser-events';

type Watched = Pick<AttemptView, 'id' | 'device' | 'proctoring'>;

/** `proctor:event`: what happened, with the device's time only for the record. */
export function sendProctorEvent(
  attemptId: string,
  type: ProctorType,
  details?: Record<string, string>,
): void {
  realtime().emit('proctor:event', {
    attemptId,
    type,
    at: new Date().toISOString(),
    ...(details ? { details } : {}),
  });
}

/**
 * While the attempt is being worked on (US-31): a heartbeat at once and every 10 seconds, and,
 * when the session proctors, every browser event sent to the server as it happens. The device's
 * time goes with each event only for the record; the server dates it by its own clock.
 */
export function useProctoring(
  attempt: Watched,
  active: boolean,
  onReport?: () => void,
  /** When the camera is used: its state, sent with each heartbeat (US-38). */
  cameraState?: () => { cameraOn: boolean; faces?: number },
): void {
  const { id, device } = attempt;
  const watching = active && attempt.proctoring.enabled;
  const reported = useRef(onReport);
  const camera = useRef(cameraState);
  useEffect(() => {
    reported.current = onReport;
    camera.current = cameraState;
  });

  useEffect(() => {
    if (!active) return;
    // Volatile: a heartbeat held through a network loss says nothing once it arrives late.
    const beat = () =>
      realtime().emitVolatile('attempt:heartbeat', {
        attemptId: id,
        ...camera.current?.(),
      });
    beat();
    const timer = window.setInterval(beat, HEARTBEAT_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [id, active]);

  useEffect(() => {
    if (!watching) return;
    const collector = new BrowserEventCollector(window, document, device, (type, details) => {
      sendProctorEvent(id, type, details);
      reported.current?.();
    });
    collector.start();
    return () => collector.stop();
  }, [id, device, watching]);
}

/**
 * Full screen on a computer when the session asks for it (US-31 criterion 3). A browser lets a
 * page enter it only on a click, so the page asks with a button, and again after leaving it.
 */
export function useFullscreen(attempt: Watched, active: boolean) {
  const required =
    active &&
    attempt.device === 'may_tinh' &&
    attempt.proctoring.enabled &&
    attempt.proctoring.fullscreen &&
    document.fullscreenEnabled === true;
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
    /** The learner was in full screen and left it. */
    left,
    enter: () => {
      document.documentElement.requestFullscreen?.().catch(() => undefined);
    },
  };
}
