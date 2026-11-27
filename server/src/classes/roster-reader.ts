import { emailSchema, MAX_ROSTER_ROWS, type RosterRowError } from '@app/shared';

/** One cell as the workbook reader hands it over. */
export type Cell = string | number | boolean | Date | null | undefined;

/** A row of a class list that passed every check. */
export interface RosterRow {
  /** Row number as Excel shows it. */
  row: number;
  name: string;
  email: string | null;
  code: string | null;
  /** `YYYY-MM-DD` */
  birthDate: string | null;
  homeClass: string | null;
}

export type RosterReadResult =
  { ok: true; rows: RosterRow[]; errors: RosterRowError[] } | { ok: false; message: string };

type Column = 'code' | 'name' | 'birthDate' | 'email' | 'homeClass';

/** Header texts people write, without accents and in lower case. */
const HEADERS: Record<string, Column> = {
  ma: 'code',
  'ma so': 'code',
  'ma sinh vien': 'code',
  'ma hoc sinh': 'code',
  'ma sv': 'code',
  'ma hs': 'code',
  mssv: 'code',
  'ho ten': 'name',
  'ho va ten': 'name',
  'ngay sinh': 'birthDate',
  email: 'email',
  'e-mail': 'email',
  'lop goc': 'homeClass',
  lop: 'homeClass',
  'lop sinh hoat': 'homeClass',
  'lop chu nhiem': 'homeClass',
};

/** "Họ và Tên " → "ho va ten" */
function headerKey(cell: Cell): string {
  return String(cell ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const isBlank = (cell: Cell) => cell === null || cell === undefined || String(cell).trim() === '';
const text = (cell: Cell) => (isBlank(cell) ? '' : String(cell).trim());

const pad = (value: number) => String(value).padStart(2, '0');

/** A real calendar day, or null for 31/02 and the like. */
function isoDay(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Excel counts days from 30/12/1899 (with the 1900 leap-year bug built into that origin). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

/** Date cells, Excel serial numbers, `dd/mm/yyyy` and `yyyy-mm-dd`; undefined if unreadable. */
function readDate(cell: Cell): string | null | undefined {
  if (isBlank(cell)) return null;
  if (cell instanceof Date) {
    return isoDay(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate()) ?? undefined;
  }
  if (typeof cell === 'number') {
    if (!Number.isInteger(cell) || cell < 1) return undefined;
    const date = new Date(EXCEL_EPOCH_MS + cell * 86_400_000);
    return isoDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()) ?? undefined;
  }
  const value = text(cell);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (dmy) return isoDay(Number(dmy[3]), Number(dmy[2]), Number(dmy[1])) ?? undefined;
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (ymd) return isoDay(Number(ymd[1]), Number(ymd[2]), Number(ymd[3])) ?? undefined;
  return undefined;
}

/** Same rule as the code on the account page (`updateProfileSchema`). */
const CODE_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Reads a class list (US-15): the first non-empty row names the columns, every later row is a
 * person. Rows with mistakes are reported by their Excel row number and left out; the others
 * are returned for import.
 */
export class RosterReader {
  /** @param today `YYYY-MM-DD` at the school (from the server clock); bounds birth dates. */
  constructor(private readonly today: string) {}

  read(sheet: Cell[][]): RosterReadResult {
    const headerIndex = sheet.findIndex((row) => row.some((cell) => !isBlank(cell)));
    if (headerIndex < 0) return { ok: false, message: 'File không có dữ liệu.' };

    const columns = new Map<Column, number>();
    sheet[headerIndex]!.forEach((cell, index) => {
      const column = HEADERS[headerKey(cell)];
      if (column && !columns.has(column)) columns.set(column, index);
    });
    if (!columns.has('name')) return { ok: false, message: 'File cần có cột "Họ tên".' };
    if (!columns.has('code') && !columns.has('email')) {
      return { ok: false, message: 'File cần có cột "Mã" hoặc cột "Email".' };
    }

    const body = sheet
      .slice(headerIndex + 1)
      .map((cells, index) => ({ cells, row: headerIndex + index + 2 }))
      .filter(({ cells }) => cells.some((cell) => !isBlank(cell)));
    if (body.length === 0) return { ok: false, message: 'File không có dữ liệu.' };
    if (body.length > MAX_ROSTER_ROWS) {
      return {
        ok: false,
        message: `File có quá ${MAX_ROSTER_ROWS} dòng. Hãy chia thành nhiều file.`,
      };
    }

    const at = (cells: Cell[], column: Column): Cell => {
      const index = columns.get(column);
      return index === undefined ? null : cells[index];
    };
    const rows: RosterRow[] = [];
    const errors: RosterRowError[] = [];
    const seenEmail = new Map<string, number>();
    const seenCode = new Map<string, number>();

    for (const { cells, row } of body) {
      const problems: string[] = [];

      const name = text(at(cells, 'name'));
      if (!name) problems.push('Thiếu họ tên.');
      else if (name.length > 100) problems.push('Họ tên dài tối đa 100 ký tự.');

      const rawDate = at(cells, 'birthDate');
      const birthDate = readDate(rawDate);
      if (birthDate === undefined) {
        problems.push(`Ngày sinh không hợp lệ: "${text(rawDate)}". Dùng dạng ngày/tháng/năm.`);
      }

      const rawEmail = text(at(cells, 'email'));
      const rawCode = text(at(cells, 'code'));
      if (!rawEmail && !rawCode) problems.push('Cần có mã hoặc email để tìm tài khoản.');

      let email: string | null = null;
      if (rawEmail) {
        const parsed = emailSchema.safeParse(rawEmail);
        if (parsed.success) email = parsed.data;
        else problems.push(`Email không hợp lệ: "${rawEmail}".`);
      }

      let code: string | null = null;
      if (rawCode) {
        if (rawCode.length > 20) problems.push('Mã dài tối đa 20 ký tự.');
        else if (!CODE_PATTERN.test(rawCode)) {
          problems.push(
            `Mã chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới: "${rawCode}".`,
          );
        } else code = rawCode;
      }

      if (birthDate && birthDate > this.today) problems.push('Ngày sinh không được sau hôm nay.');

      const homeClass = text(at(cells, 'homeClass')) || null;
      if (homeClass && homeClass.length > 50) problems.push('Lớp gốc dài tối đa 50 ký tự.');

      if (problems.length === 0) {
        const sameEmail = email ? seenEmail.get(email) : undefined;
        const sameCode = code ? seenCode.get(code.toUpperCase()) : undefined;
        if (sameEmail) problems.push(`Trùng email với hàng ${sameEmail}.`);
        else if (sameCode) problems.push(`Trùng mã với hàng ${sameCode}.`);
      }

      if (problems.length > 0) {
        errors.push({ row, message: problems.join(' ') });
        continue;
      }
      if (email) seenEmail.set(email, row);
      if (code) seenCode.set(code.toUpperCase(), row);
      rows.push({ row, name, email, code, birthDate: birthDate ?? null, homeClass });
    }

    return { ok: true, rows, errors };
  }
}
