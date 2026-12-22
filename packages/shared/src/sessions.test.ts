import { describe, expect, it } from 'vitest';
import { createSessionsSchema, DEFAULT_SESSION_CONFIG, sessionConfigSchema } from './sessions';

const times = {
  assignAt: null,
  openAt: '2026-12-01T08:00:00.000Z',
  closeAt: '2026-12-01T09:00:00.000Z',
  durationMinutes: 45,
};

describe('session configuration (US-22 criterion 2)', () => {
  it('fills the defaults of section 8.4 and of the decisions', () => {
    expect(DEFAULT_SESSION_CONFIG).toEqual({
      shuffleQuestions: true,
      shuffleOptions: true,
      review: 'chi_diem',
      reviewAfter: { amount: 1, unit: 'ngay' },
      devices: 'ca_hai',
      proctoring: {
        enabled: true,
        camera: 'bat_buoc_may_tinh',
        countedTypes: ['01', '02', '03', '04', '05', '07', '08', '09', '10'],
        fullscreen: true,
        // Section 8.9: absent for more than 3 s, head turned past 35° (Q3 may change them).
        thresholds: { noFaceSeconds: 3, turnDegrees: 35 },
      },
    });
    const parsed = createSessionsSchema.parse({ examId: 'e1', classroomIds: ['c1'], ...times });
    expect(parsed).toMatchObject({
      lateFullTime: true,
      maxAttempts: 1,
      config: {
        shuffleQuestions: true,
        shuffleOptions: true,
        review: 'chi_diem',
        reviewAfter: { amount: 1, unit: 'ngay' },
        devices: 'ca_hai',
      },
    });
    // Proctoring left out is filled on the server from the administrator's defaults (US-51).
    expect(parsed.config.proctoring).toBeUndefined();
  });

  it('ignores the legacy detection-only setting without enabling warnings', () => {
    expect(sessionConfigSchema.parse({ proctoring: { phoneDetection: true } })).toEqual(
      DEFAULT_SESSION_CONFIG,
    );
  });

  it('has no violation type 06: the loss of network is never a violation', () => {
    const result = sessionConfigSchema.safeParse({ proctoring: { countedTypes: ['04', '06'] } });
    expect(result.success).toBe(false);
  });

  it('refuses a class chosen twice and the schedule rules', () => {
    expect(
      createSessionsSchema.safeParse({ examId: 'e1', classroomIds: ['c1', 'c1'], ...times })
        .success,
    ).toBe(false);
    const late = createSessionsSchema.safeParse({
      examId: 'e1',
      classroomIds: ['c1'],
      ...times,
      closeAt: times.openAt,
    });
    expect(late.success ? [] : late.error.issues.map((issue) => issue.path.join('.'))).toEqual([
      'closeAt',
    ]);
  });
});
