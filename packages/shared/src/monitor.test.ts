import { describe, expect, it } from 'vitest';
import {
  filterMonitor,
  monitorStateOf,
  monitorSummary,
  sortByRisk,
  type MonitorLearner,
} from './monitor';

const row = (extra: Partial<MonitorLearner> = {}): MonitorLearner => ({
  learnerId: 'l1',
  name: 'Nguyễn Văn An',
  code: 'SV001',
  attemptId: 'a1',
  status: 'dang_lam',
  device: 'may_tinh',
  cameraOn: false,
  answered: 3,
  violationCount: 0,
  signalLost: false,
  lastSeenAt: null,
  startedAt: '2026-12-01T01:00:00.000Z',
  submittedAt: null,
  deadlineAt: '2026-12-01T01:45:00.000Z',
  ...extra,
});

describe('monitorStateOf (G8, section 10.8)', () => {
  it('reads the state of a card from the attempt', () => {
    expect(monitorStateOf(row({ status: 'bi_dung', violationCount: 3 }))).toBe('bi_dung');
    expect(monitorStateOf(row({ violationCount: 3 }))).toBe('bao_do');
    expect(monitorStateOf(row({ violationCount: 2 }))).toBe('canh_bao');
    expect(monitorStateOf(row({ signalLost: true, violationCount: 1 }))).toBe('mat_ket_noi');
    expect(monitorStateOf(row({ violationCount: 1 }))).toBe('nhac_nho');
    expect(monitorStateOf(row())).toBe('binh_thuong');
    expect(monitorStateOf(row({ status: 'da_nop' }))).toBe('da_nop');
    expect(monitorStateOf(row({ status: 'chua_vao', attemptId: null }))).toBe('chua_vao');
  });
});

describe('sortByRisk (US-34 criterion 1)', () => {
  it('puts stopped first, then red, warning, lost signal, reminder, normal, submitted, not started', () => {
    const rows = [
      row({ learnerId: 'normal', name: 'B' }),
      row({ learnerId: 'submitted', status: 'da_nop' }),
      row({ learnerId: 'absent', status: 'chua_vao', attemptId: null }),
      row({ learnerId: 'reminder', violationCount: 1 }),
      row({ learnerId: 'red', violationCount: 3 }),
      row({ learnerId: 'lost', signalLost: true }),
      row({ learnerId: 'stopped', status: 'bi_dung', violationCount: 3 }),
      row({ learnerId: 'warning', violationCount: 2 }),
      row({ learnerId: 'normal-a', name: 'A' }),
    ];
    expect(sortByRisk(rows).map((item) => item.learnerId)).toEqual([
      'stopped',
      'red',
      'warning',
      'lost',
      'reminder',
      'normal-a',
      'normal',
      'submitted',
      'absent',
    ]);
  });
});

describe('monitorSummary', () => {
  it('counts the five tiles; "Cần chú ý" is red, warning or lost signal', () => {
    const summary = monitorSummary([
      row(),
      row({ violationCount: 2 }),
      row({ violationCount: 3 }),
      row({ signalLost: true }),
      row({ status: 'da_nop' }),
      row({ status: 'bi_dung', violationCount: 3 }),
      row({ status: 'chua_vao', attemptId: null }),
    ]);
    expect(summary).toEqual({ working: 4, submitted: 1, notStarted: 1, stopped: 1, attention: 3 });
  });
});

describe('filterMonitor (US-34 criterion 3)', () => {
  const rows = [
    row({ learnerId: 'a', name: 'Nguyễn Văn An', code: 'SV001' }),
    row({ learnerId: 'b', name: 'Trần Thị Bình', code: 'SV002', violationCount: 3 }),
    row({ learnerId: 'c', name: 'Lê Văn Cường', code: 'SV003', status: 'bi_dung' }),
    row({ learnerId: 'd', name: 'Phạm Dũng', code: null, status: 'da_nop' }),
  ];
  const ids = (filter: Parameters<typeof filterMonitor>[1], query = '') =>
    filterMonitor(rows, filter, query).map((item) => item.learnerId);

  it('filters by group', () => {
    expect(ids('tat_ca')).toEqual(['a', 'b', 'c', 'd']);
    expect(ids('can_chu_y')).toEqual(['b']);
    expect(ids('bi_dung')).toEqual(['c']);
    expect(ids('da_nop')).toEqual(['d']);
  });

  it('finds by name without accents or case, and by code', () => {
    expect(ids('tat_ca', 'binh')).toEqual(['b']);
    expect(ids('tat_ca', 'TRẦN')).toEqual(['b']);
    expect(ids('tat_ca', 'sv003')).toEqual(['c']);
    expect(ids('can_chu_y', 'cuong')).toEqual([]);
  });
});
