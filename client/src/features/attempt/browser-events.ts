import { browserTypesOf, type BrowserType, type Device } from '@app/shared';

type Report = (type: BrowserType, details?: Record<string, string>) => void;

// Detect large reductions only. Browser chrome, keyboards and rotation change the viewport too.
export function reducedWindow(w: number, h: number, sw: number, sh: number, typing: boolean) {
  if (!sw || !sh || !w || !h) return false;
  const rotated = sw > sh !== w > h;
  if (rotated && Math.abs(w - sh) < 12 && Math.abs(h - sw) < 96) return false;
  return w < sw * 0.85 || (!typing && h < sh * 0.68);
}
export function mobileWindowReduced() {
  const typing =
    document.activeElement?.matches(
      'input:not([type=radio]):not([type=checkbox]),textarea,[contenteditable=true]',
    ) ?? false;
  return reducedWindow(
    window.outerWidth || innerWidth,
    window.outerHeight || innerHeight,
    screen.width,
    screen.height,
    typing,
  );
}

/**
 * Turns browser events into the violation types of section 8.7 (US-31). It only reports; the
 * server decides what counts (US-32). On a computer a hidden page is a switched tab (04), which
 * also covers a minimised window: the browser cannot tell the two apart; leaving the page
 * (closing the tab, going elsewhere) is 05. On a phone every hidden page is 05.
 */
export class BrowserEventCollector {
  private readonly types: ReadonlySet<BrowserType>;
  private readonly off: (() => void)[] = [];
  private wasFullscreen = false;

  constructor(
    private readonly win: Window,
    private readonly doc: Document,
    private readonly device: Device,
    private readonly report: Report,
  ) {
    this.types = new Set(browserTypesOf(device));
  }

  start(): void {
    if (this.off.length > 0) return;
    this.wasFullscreen = Boolean(this.doc.fullscreenElement);
    this.listen(this.doc, 'visibilitychange', () => {
      if (this.doc.visibilityState === 'hidden') {
        this.send(this.device === 'dien_thoai' ? '05' : '04');
      }
    });
    // A phone reports leaving by the hidden page alone (section 8.7: not `pagehide` there).
    if (this.device === 'may_tinh') this.listen(this.win, 'pagehide', () => this.send('05'));
    this.listen(this.win, 'blur', () => this.send('07'));
    // The pointer leaving the page itself, not moving between parts of it.
    this.listen(this.doc.documentElement, 'mouseleave', () => this.send('08'));
    this.listen(this.win, 'keyup', (event) => {
      if ((event as KeyboardEvent).key === 'PrintScreen') this.send('09');
    });
    this.listen(this.doc, 'fullscreenchange', () => {
      const now = Boolean(this.doc.fullscreenElement);
      if (this.wasFullscreen && !now) this.send('10');
      this.wasFullscreen = now;
    });
  }

  stop(): void {
    for (const remove of this.off.splice(0)) remove();
  }

  private send(type: BrowserType): void {
    // A phone has no tab of its own (its hidden page is 05), no focus, mouse or PrintScreen.
    if (this.types.has(type)) this.report(type);
  }

  private listen(target: EventTarget, name: string, handler: (event: Event) => void): void {
    target.addEventListener(name, handler);
    this.off.push(() => target.removeEventListener(name, handler));
  }
}
