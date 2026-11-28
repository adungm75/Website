import { DEFAULT_SESSION_CONFIG } from '@app/shared';
import { describe, expect, it } from 'vitest';
import {
  emptyForm,
  formErrors,
  timeline,
  toCreateInput,
  type SessionFormValues,
} from './session-form';

const filled = (changes: Partial<SessionFormValues> = {}): SessionFormValues => ({
  ...emptyForm('e1'),
  classroomIds: ['c1'],
  openAt: '2026-12-01T08:00',
  closeAt: '2026-12-01T09:00',
  ...changes,
});

describe('session form (G7, US-22)', () => {
  it('starts from the defaults of criterion 2', () => {
    expect(emptyForm()).toMatchObject({
      lateFullTime: true,
      maxAttempts: '1',
      assignAt: '',
      config: DEFAULT_SESSION_CONFIG,
    });
  });

  it('sends Vietnam wall time as UTC, and an empty assign time as "at once"', () => {
    expect(toCreateInput(filled())).toMatchObject({
      examId: 'e1',
      classroomIds: ['c1'],
      assignAt: null,
      openAt: '2026-12-01T01:00:00.000Z',
      closeAt: '2026-12-01T02:00:00.000Z',
      durationMinutes: 45,
      maxAttempts: 1,
    });
  });

  it('shows the time rules as soon as they are broken (criterion 3)', () => {
    expect(formErrors(filled())).toEqual({});
    expect(formErrors(filled({ closeAt: '2026-12-01T07:00' }))).toMatchObject({
      closeAt: 'Giờ đóng phải sau giờ mở.',
    });
    expect(formErrors(filled({ assignAt: '2026-12-01T08:30' }))).toMatchObject({
      assignAt: 'Giờ giao không được sau giờ mở.',
    });
    expect(formErrors(filled({ durationMinutes: '0' }))).toMatchObject({
      durationMinutes: 'Thời lượng phải lớn hơn 0 phút.',
    });
    expect(formErrors(filled({ openAt: '' }))).toMatchObject({ openAt: 'Giờ mở không hợp lệ.' });
    expect(formErrors(filled({ classroomIds: [] }))).toMatchObject({
      classroomIds: 'Chọn ít nhất một lớp.',
    });
  });

  it('previews the four times, ending when the last attempt must be in', () => {
    expect(timeline(filled())).toEqual([
      { label: 'Giao', at: null },
      { label: 'Mở', at: '2026-12-01T01:00:00.000Z' },
      { label: 'Đóng vào thi', at: '2026-12-01T02:00:00.000Z' },
      { label: 'Bài cuối phải nộp', at: '2026-12-01T02:45:00.000Z' },
    ]);
    expect(timeline(filled({ lateFullTime: false }))?.at(-1)?.at).toBe('2026-12-01T02:00:00.000Z');
    expect(timeline(filled({ closeAt: '' }))).toBeUndefined();
  });
});
