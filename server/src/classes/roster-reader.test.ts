import { MAX_ROSTER_ROWS } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { RosterReader, type Cell } from './roster-reader';

const TODAY = '2026-11-28';
const read = (sheet: Cell[][]) => new RosterReader(TODAY).read(sheet);

const HEADER: Cell[] = ['Mã sinh viên', 'Họ và tên', 'Ngày sinh', 'Email', 'Lớp sinh hoạt'];

describe('RosterReader · columns', () => {
  it('reads the usual columns, whatever their accents, case or order', () => {
    const result = read([
      ['  EMAIL ', 'ho ten', 'MA SO', 'ngay sinh', 'Lop goc'],
      ['An@Example.com', ' Nguyễn Văn An ', 2310001, '09/03/2005', '23KTMT2'],
    ]);
    expect(result).toEqual({
      ok: true,
      errors: [],
      rows: [
        {
          row: 2,
          name: 'Nguyễn Văn An',
          email: 'an@example.com',
          code: '2310001',
          birthDate: '2005-03-09',
          homeClass: '23KTMT2',
        },
      ],
    });
  });

  it('starts at the first row that is not empty', () => {
    const result = read([[], [null, ''], ['Họ tên', 'Mã học sinh'], ['Trần Thị Bình', 'HS01']]);
    expect(result.ok && result.rows).toEqual([
      expect.objectContaining({ row: 4, name: 'Trần Thị Bình', code: 'HS01', email: null }),
    ]);
  });

  it('refuses a file without a name column or without any way to find the account', () => {
    expect(
      read([
        ['Mã', 'Email'],
        ['1', 'a@b.vn'],
      ]),
    ).toEqual({
      ok: false,
      message: 'File cần có cột "Họ tên".',
    });
    expect(
      read([
        ['Họ tên', 'Ngày sinh'],
        ['An', '2005-03-09'],
      ]),
    ).toEqual({
      ok: false,
      message: 'File cần có cột "Mã" hoặc cột "Email".',
    });
    expect(read([])).toEqual({ ok: false, message: 'File không có dữ liệu.' });
    expect(read([HEADER])).toEqual({ ok: false, message: 'File không có dữ liệu.' });
  });

  it(`refuses more than ${MAX_ROSTER_ROWS} rows`, () => {
    const rows = Array.from({ length: MAX_ROSTER_ROWS + 1 }, (_, i) => [`HS${i}`, `Người ${i}`]);
    expect(read([['Mã', 'Họ tên'], ...rows])).toEqual({
      ok: false,
      message: `File có quá ${MAX_ROSTER_ROWS} dòng. Hãy chia thành nhiều file.`,
    });
  });
});

describe('RosterReader · values', () => {
  it('accepts the date forms a spreadsheet produces', () => {
    const result = read([
      HEADER,
      ['1', 'A', new Date(Date.UTC(2005, 2, 9)), null, null],
      ['2', 'B', '2005-03-09', null, null],
      ['3', 'C', '9/3/2005', null, null],
      ['4', 'D', 38420, null, null], // Excel serial number of 09/03/2005
      ['5', 'E', null, null, null],
    ]);
    expect(result.ok && result.rows.map((row) => row.birthDate)).toEqual([
      '2005-03-09',
      '2005-03-09',
      '2005-03-09',
      '2005-03-09',
      null,
    ]);
  });

  it('skips empty rows without counting them as errors', () => {
    const result = read([
      HEADER,
      ['1', 'A', null, null, null],
      [null, null, null, null, null],
      ['2', 'B'],
    ]);
    expect(result.ok && result.rows.map((row) => row.row)).toEqual([2, 4]);
    expect(result.ok && result.errors).toEqual([]);
  });
});

describe('RosterReader · rows with mistakes', () => {
  it('reports each wrong row by its Excel row number and keeps the good ones', () => {
    const result = read([
      HEADER,
      ['2310001', 'Nguyễn Văn An', '09/03/2005', 'an@example.com', '23KTMT2'],
      ['2310002', '', '10/03/2005', null, null],
      ['2310003', 'Lê Văn Cường', '31/02/2005', null, null],
      ['2310004', 'Phạm Thị Dung', 'hôm qua', null, null],
      [null, 'Hoàng Văn Em', null, null, null],
      ['2310006', 'Võ Thị Giang', null, 'giang@', null],
      ['23 10 007', 'Đỗ Văn Hải', null, null, null],
      ['2310008', 'Bùi Thị Hoa', '01/01/2030', null, null],
      ['2310009', 'Ngô Văn Khoa', null, 'AN@example.com', null],
      ['2310001', 'Nguyễn Văn An (2)', null, null, null],
    ]);
    if (!result.ok) throw new Error(result.message);
    expect(result.rows.map((row) => row.row)).toEqual([2]);
    expect(result.errors).toEqual([
      { row: 3, message: 'Thiếu họ tên.' },
      { row: 4, message: 'Ngày sinh không hợp lệ: "31/02/2005". Dùng dạng ngày/tháng/năm.' },
      { row: 5, message: 'Ngày sinh không hợp lệ: "hôm qua". Dùng dạng ngày/tháng/năm.' },
      { row: 6, message: 'Cần có mã hoặc email để tìm tài khoản.' },
      { row: 7, message: 'Email không hợp lệ: "giang@".' },
      {
        row: 8,
        message: 'Mã chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới: "23 10 007".',
      },
      { row: 9, message: 'Ngày sinh không được sau hôm nay.' },
      { row: 10, message: 'Trùng email với hàng 2.' },
      { row: 11, message: 'Trùng mã với hàng 2.' },
    ]);
  });

  it('lists every mistake of a row in one message', () => {
    const result = read([HEADER, [null, '', 'x', null, null]]);
    expect(result.ok && result.errors).toEqual([
      {
        row: 2,
        message:
          'Thiếu họ tên. Ngày sinh không hợp lệ: "x". Dùng dạng ngày/tháng/năm. Cần có mã hoặc email để tìm tài khoản.',
      },
    ]);
  });
});
