import type { CameraThresholds, CameraType, Device } from '@app/shared';
import { useEffect, useRef, useState } from 'react';
import { BrowserCameraPorts } from './browser-camera';
import { CameraMonitor, type CameraPorts, type CameraStatus } from './camera-monitor';

export interface CameraHandle {
  /** Null while the camera is not used. */
  status: CameraStatus | null;
  /** The camera's stream for a preview, while it is on. */
  stream: MediaStream | null;
  /** For the heartbeat. */
  state(): { cameraOn: boolean; faces?: number };
  /** A photo of this moment for a violation (US-39), encoded when called; null without a picture. */
  snapshot(): (() => Promise<Blob | null>) | null;
  /** Releases the camera and asks for it again (after the learner allowed it, say). */
  retry(): void;
}

/**
 * Runs the camera while `enabled` (US-38): started when it turns true, released when it turns
 * false or the page goes. `onViolation` gets camera events as `CameraRules` reports them.
 */
export function useCamera(
  device: Device,
  enabled: boolean,
  onViolation?: (type: CameraType) => void,
  ports: () => CameraPorts = () => new BrowserCameraPorts(),
  /** The session's (US-51); read when the camera starts. */
  thresholds?: CameraThresholds,
  phoneDetection = false,
): CameraHandle {
  const [status, setStatus] = useState<CameraStatus | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [round, setRound] = useState(0);
  const monitor = useRef<CameraMonitor | null>(null);
  const report = useRef(onViolation);
  const makePorts = useRef(ports);
  const limits = useRef(thresholds);
  useEffect(() => {
    report.current = onViolation;
    limits.current = thresholds;
  });

  useEffect(() => {
    if (!enabled) return;
    const camera = new CameraMonitor(
      device,
      makePorts.current(),
      {
        status: (next) => {
          setStatus(next);
          setStream(camera.stream);
        },
        violation: (type) => report.current?.(type),
      },
      limits.current,
      phoneDetection,
    );
    monitor.current = camera;
    void camera.start();
    return () => {
      camera.stop();
      monitor.current = null;
      setStatus(null);
      setStream(null);
    };
  }, [device, enabled, round, phoneDetection]);

  return {
    status,
    stream,
    state: () => monitor.current?.state ?? { cameraOn: false },
    snapshot: () => monitor.current?.snapshot() ?? null,
    retry: () => setRound((count) => count + 1),
  };
}
