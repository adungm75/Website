/**
 * Whether the learner turned the camera on at H3 when the session leaves it to them, kept for
 * this tab so the exam page (H4) and a reload of it follow the same choice.
 */
const key = (sessionId: string) => `camera-choice:${sessionId}`;

export function cameraChosen(sessionId: string): boolean {
  try {
    return sessionStorage.getItem(key(sessionId)) === 'on';
  } catch {
    return false;
  }
}

export function chooseCamera(sessionId: string, on: boolean): void {
  try {
    if (on) sessionStorage.setItem(key(sessionId), 'on');
    else sessionStorage.removeItem(key(sessionId));
  } catch {
    // Storage blocked: the exam page then runs without the optional camera.
  }
}
