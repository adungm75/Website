import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, resetDatabase } from '../../test/context';

const ctx = createTestContext();
const { prisma } = ctx;

beforeEach(() => resetDatabase(prisma));
afterAll(() => ctx.close());

/** Section 6.1 of the specification, in the lower-case form used inside MySQL. */
const EXPECTED_TABLES = [
  'bai_thi',
  'ban_nhap',
  'ca_thi',
  'cau_hinh_giam_sat',
  'cau_hinh_truong',
  'cau_hoi',
  'dang_ky_day',
  'de_thi',
  'de_thi_cau_hoi',
  'dong_y',
  'hoc_ky',
  'lop_hoc',
  'ma_xac_minh',
  'mon_hoc',
  'nam_hoc',
  'nguoi_dung',
  'nhat_ky',
  'phien_ai',
  'phien_dang_nhap',
  'tai_khoan_lien_ket',
  'thanh_vien_lop',
  'thong_bao',
  'tra_loi',
  'vi_pham',
];

describe('database schema', () => {
  it('contains exactly the tables of the data dictionary', async () => {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      SELECT TABLE_NAME AS name FROM information_schema.tables WHERE table_schema = DATABASE()`;
    const tables = rows.map((r) => r.name).filter((name) => name !== '_prisma_migrations');
    expect(tables.sort()).toEqual(EXPECTED_TABLES);
  });

  it('keeps the unique rules of section 6.2', async () => {
    await prisma.user.create({ data: { name: 'A', email: 'a@demo.local', code: '2310001' } });
    await expect(
      prisma.user.create({ data: { name: 'B', email: 'a@demo.local' } }),
    ).rejects.toThrow();
    await expect(prisma.user.create({ data: { name: 'C', code: '2310001' } })).rejects.toThrow();
    // "unique when present": many accounts may have no email, phone or code at all.
    await prisma.user.create({ data: { name: 'D' } });
    await prisma.user.create({ data: { name: 'E' } });
    expect(await prisma.user.count()).toBe(3);
  });

  it('gives new accounts the learner role', async () => {
    const user = await prisma.user.create({ data: { name: 'Người mới' } });
    expect(user.role).toBe('nguoi_hoc');
  });
});

describe('time handling', () => {
  it('stores DateTime values in UTC whatever the timezone of the machine', async () => {
    const instant = new Date('2026-11-16T03:04:05.678Z');
    const log = await prisma.auditLog.create({
      data: { action: 'kiem_tra', entity: 'he_thong', at: instant },
    });

    const [row] = await prisma.$queryRaw<{ raw: string }[]>`
      SELECT CAST(luc AS CHAR) AS raw FROM nhat_ky WHERE id = ${log.id}`;
    expect(row?.raw).toBe('2026-11-16 03:04:05.678');

    const again = await prisma.auditLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(again.at.toISOString()).toBe(instant.toISOString());
  });

  it('fills default timestamps with the current UTC time', async () => {
    const before = Date.now();
    const log = await prisma.auditLog.create({ data: { action: 'kiem_tra', entity: 'he_thong' } });
    expect(Math.abs(log.at.getTime() - before)).toBeLessThan(10_000);
  });

  it('keeps calendar dates stable (no shift by the timezone offset)', async () => {
    const year = await prisma.academicYear.create({
      data: {
        name: '2026–2027',
        startDate: new Date('2026-09-01T00:00:00.000Z'),
        endDate: new Date('2027-08-31T00:00:00.000Z'),
      },
    });
    const [row] = await prisma.$queryRaw<{ raw: string }[]>`
      SELECT CAST(bat_dau AS CHAR) AS raw FROM nam_hoc WHERE id = ${year.id}`;
    expect(row?.raw).toBe('2026-09-01');
    expect(year.startDate.toISOString()).toBe('2026-09-01T00:00:00.000Z');
  });

  it('round-trips Vietnamese text and JSON columns', async () => {
    await prisma.proctoringSetting.create({
      data: { key: 'thoi_gian_vang_mat_giay', value: { giay: 3, ghi_chu: 'Không thấy khuôn mặt' } },
    });
    const setting = await prisma.proctoringSetting.findUniqueOrThrow({
      where: { key: 'thoi_gian_vang_mat_giay' },
    });
    expect(setting.value).toEqual({ giay: 3, ghi_chu: 'Không thấy khuôn mặt' });
  });
});
