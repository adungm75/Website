import type { BrowserType } from '@app/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserEventCollector, reducedWindow } from './browser-events';

let collector: BrowserEventCollector | undefined;
afterEach(() => {
  collector?.stop();
  setHidden(false);
  setFullscreen(null);
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
}
function setFullscreen(element: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
}

function collect(device: 'may_tinh' | 'dien_thoai') {
  const reports: { type: BrowserType; details?: Record<string, string> }[] = [];
  collector = new BrowserEventCollector(window, document, device, (type, details) =>
    reports.push(details ? { type, details } : { type }),
  );
  collector.start();
  return reports;
}

const hide = () => {
  setHidden(true);
  document.dispatchEvent(new Event('visibilitychange'));
};
const exitFullscreen = () => {
  setFullscreen(document.documentElement);
  document.dispatchEvent(new Event('fullscreenchange'));
  setFullscreen(null);
  document.dispatchEvent(new Event('fullscreenchange'));
};

describe('BrowserEventCollector on a computer (US-31 criterion 1)', () => {
  it('reports each behaviour with its own type', () => {
    const reports = collect('may_tinh');
    hide();
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('blur'));
    document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'PrintScreen' }));
    exitFullscreen();
    expect(reports.map((report) => report.type)).toEqual(['04', '05', '07', '08', '09', '10']);
  });

  it('ignores what is not a violation: showing the page again, other keys, entering full screen', () => {
    const reports = collect('may_tinh');
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a' }));
    setFullscreen(document.documentElement);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(reports).toEqual([]);
  });

  it('stops reporting once stopped', () => {
    const reports = collect('may_tinh');
    collector!.stop();
    hide();
    window.dispatchEvent(new Event('blur'));
    expect(reports).toEqual([]);
  });
});

describe('BrowserEventCollector on a phone (US-31 criterion 2)', () => {
  it('reports a hidden page as 05 and nothing a phone cannot detect', () => {
    const reports = collect('dien_thoai');
    hide();
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('blur'));
    document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'PrintScreen' }));
    expect(reports).toEqual([{ type: '05' }]);
  });

  it('reports leaving full screen where the phone has it (Android)', () => {
    const reports = collect('dien_thoai');
    exitFullscreen();
    expect(reports).toEqual([{ type: '10' }]);
  });
});

it('recognises a reduced mobile window without treating rotation or a keyboard as a split', () => {
  expect(reducedWindow(360, 800, 360, 800, false)).toBe(false);
  expect(reducedWindow(800, 360, 800, 360, false)).toBe(false);
  expect(reducedWindow(360, 400, 360, 800, true)).toBe(false);
  expect(reducedWindow(265, 480, 360, 800, false)).toBe(true);
  expect(reducedWindow(360, 420, 360, 800, false)).toBe(true);
});
