import { MAX_ROSTER_ROWS } from '@app/shared';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { AppError } from '../common/errors';
import type { Cell } from './roster-reader';

/**
 * An .xlsx file is a zip archive. A class list of a thousand rows unpacks to well under a
 * megabyte; anything that unpacks to more than this is refused before it is opened, so a small
 * file built to unpack into gigabytes cannot exhaust the server's memory.
 */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 200;
/** Rows read at most: enough for the header, blank lines and the reader to see "too many". */
const MAX_READ_ROWS = MAX_ROSTER_ROWS + 200;

const unreadable = () =>
  new AppError(400, 'VALIDATION_ERROR', 'File không đọc được. Hãy dùng file Excel .xlsx.');

const tooLarge = () =>
  new AppError(400, 'VALIDATION_ERROR', 'File quá lớn so với một danh sách lớp.');

/**
 * Unpacks every entry as a stream and counts the bytes that really come out, stopping as soon
 * as the limit is passed. The sizes written in the archive are not trusted: they can lie.
 */
async function checkArchive(file: Buffer): Promise<void> {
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

/** `.xlsx` through ExcelJS, after checking the archive cannot exhaust the server. */
export class XlsxSheetReader implements SheetReader {
  async readFirstSheet(file: Buffer): Promise<Cell[][]> {
    await checkArchive(file);
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file as unknown as ArrayBuffer);
    } catch {
      throw unreadable();
    }
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const rows: Cell[][] = [];
    for (let number = 1; number <= Math.min(sheet.rowCount, MAX_READ_ROWS); number++) {
      const values = sheet.getRow(number).values;
      // `values` is 1-based: index 0 is always empty.
      rows.push(Array.isArray(values) ? values.slice(1).map(plain) : []);
    }
    return rows;
  }
}
