import { Readable } from 'node:stream';
import { MAX_ROSTER_ROWS } from '@app/shared';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { AppError } from './errors';

/** One cell as the workbook reader hands it over. */
export type Cell = string | number | boolean | Date | null | undefined;

/**
 * An .xlsx file is a zip archive. A class list of a thousand rows unpacks to well under a
 * megabyte; anything that unpacks to more than this is refused before it is opened, so a small
 * file built to unpack into gigabytes cannot exhaust the server's memory.
 */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 200;

/** How much one kind of spreadsheet may hold; the defaults are those of a class list. */
export interface SheetLimits {
  /** Rows read at most: enough for the header, blank lines and the reader to see "too many". */
  maxRows: number;
  /** Why a file that unpacks to too much is refused, in the words of its screen. */
  tooLargeMessage: string;
}

const ROSTER_LIMITS: SheetLimits = {
  maxRows: MAX_ROSTER_ROWS + 200,
  tooLargeMessage: 'File quá lớn so với một danh sách lớp.',
};

const UNREADABLE = 'File không đọc được. Hãy dùng file Excel .xlsx.';

/**
 * Unpacks every entry as a stream and counts the bytes that really come out, stopping as soon
 * as the limit is passed. The sizes written in the archive are not trusted: they can lie.
 */
export async function checkArchive(
  file: Buffer,
  tooLargeMessage: string,
  unreadableMessage = UNREADABLE,
): Promise<void> {
  const unreadable = () => new AppError(400, 'VALIDATION_ERROR', unreadableMessage);
  const tooLarge = () => new AppError(400, 'VALIDATION_ERROR', tooLargeMessage);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw unreadable();
  }
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  if (entries.length > MAX_ENTRIES) throw tooLarge();

  let total = 0;
  for (const entry of entries) {
    await new Promise<void>((resolve, reject) => {
      const stream = entry.nodeStream('nodebuffer');
      stream
        .on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_UNPACKED_BYTES) {
            stream.pause();
            reject(tooLarge());
          }
        })
        .on('error', () => reject(unreadable()))
        .on('end', () => resolve())
        .resume();
    });
  }
}

/** ExcelJS hands over rich text, links and formulas as objects; the roster wants plain values. */
function plain(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Date
  ) {
    return value;
  }
  if (typeof value === 'object') {
    const object = value as {
      richText?: { text: string }[];
      text?: unknown;
      result?: unknown;
      error?: unknown;
    };
    if (Array.isArray(object.richText)) return object.richText.map((part) => part.text).join('');
    if ('text' in object) return plain(object.text); // a hyperlink, as e-mail cells often are
    if ('result' in object) return plain(object.result); // a formula
  }
  return null;
}

/** Adapter for spreadsheet files (section 3.3): the roster reader never sees the format. */
export interface SheetReader {
  /** The cells of the first sheet, row by row (index 0 is row 1). */
  readFirstSheet(file: Buffer): Promise<Cell[][]>;
}

/** Spreadsheets of any layout: a chosen sheet of an .xlsx file, or a .csv file. */
export interface WorkbookReader {
  /** The sheet called `preferred` if the workbook has one, else the first sheet. */
  readSheet(file: Buffer, preferred?: string): Promise<Cell[][]>;
  readCsv(file: Buffer): Promise<Cell[][]>;
}

/** `.xlsx` through ExcelJS, after checking the archive cannot exhaust the server. */
export class XlsxSheetReader implements SheetReader, WorkbookReader {
  constructor(private readonly limits: SheetLimits = ROSTER_LIMITS) {}

  readFirstSheet(file: Buffer): Promise<Cell[][]> {
    return this.readSheet(file);
  }

  async readSheet(file: Buffer, preferred?: string): Promise<Cell[][]> {
    await checkArchive(file, this.limits.tooLargeMessage);
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file as unknown as ArrayBuffer);
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', UNREADABLE);
    }
    const sheet =
      (preferred !== undefined ? workbook.getWorksheet(preferred) : undefined) ??
      workbook.worksheets[0];
    return sheet ? this.rowsOf(sheet) : [];
  }

  /** A `.csv` file (UTF-8, as Excel saves "CSV UTF-8"), read into the same cells. */
  async readCsv(file: Buffer): Promise<Cell[][]> {
    const workbook = new ExcelJS.Workbook();
    let sheet: ExcelJS.Worksheet;
    try {
      // Excel starts a UTF-8 CSV with a byte order mark; it is not part of the first header.
      const raw = file.toString('utf8');
      const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
      sheet = await workbook.csv.read(Readable.from([text]));
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'File CSV không đọc được.');
    }
    return this.rowsOf(sheet);
  }

  private rowsOf(sheet: ExcelJS.Worksheet): Cell[][] {
    const rows: Cell[][] = [];
    for (let number = 1; number <= Math.min(sheet.rowCount, this.limits.maxRows); number++) {
      const values = sheet.getRow(number).values;
      // `values` is 1-based: index 0 is always empty.
      rows.push(Array.isArray(values) ? values.slice(1).map(plain) : []);
    }
    return rows;
  }
}
