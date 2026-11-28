import { describe, expect, it } from 'vitest';
import { visibilityOf } from './results.service';

const end = new Date('2026-12-01T02:00:00.000Z');
const at = (hours: number) => new Date(end.getTime() + hours * 3_600_000);

describe('visibilityOf (US-30)', () => {
  it('keeps the session’s mode without K, holding back the answers until the end', () => {
    expect(
      visibilityOf({ review: 'bai_lam', reviewAfter: null }, { endsAt: end, ended: false }, at(-1)),
    ).toEqual({
      level: 'bai_lam',
      moreAt: null,
    });
    expect(
      visibilityOf(
        { review: 'bai_lam_va_dap_an', reviewAfter: null },
        { endsAt: end, ended: false },
        at(-1),
      ),
    ).toEqual({ level: 'bai_lam', moreAt: end });
    expect(
      visibilityOf(
        { review: 'bai_lam_va_dap_an', reviewAfter: null },
        { endsAt: end, ended: true },
        at(0),
      ),
    ).toEqual({ level: 'bai_lam_va_dap_an', moreAt: null });
  });

  it('with K shows the score only (or nothing for khong) until end + K, then everything', () => {
    const k = { amount: 3, unit: 'gio' as const };
    expect(
      visibilityOf({ review: 'bai_lam', reviewAfter: k }, { endsAt: end, ended: true }, at(1)),
    ).toEqual({
      level: 'chi_diem',
      moreAt: at(3),
    });
    expect(
      visibilityOf({ review: 'khong', reviewAfter: k }, { endsAt: end, ended: true }, at(1)),
    ).toEqual({
      level: 'khong',
      moreAt: at(3),
    });
    expect(
      visibilityOf({ review: 'khong', reviewAfter: k }, { endsAt: end, ended: true }, at(3)),
    ).toEqual({
      level: 'bai_lam_va_dap_an',
      moreAt: null,
    });
  });
});
