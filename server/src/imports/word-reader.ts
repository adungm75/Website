import mammoth from 'mammoth';
import { AppError } from '../common/errors';
import { checkArchive } from '../common/workbook';

/** Adapter for Word files (section 3.3): the importer only ever sees their text. */
export interface WordTextExtractor {
  extract(file: Buffer): Promise<string>;
}

/**
 * The text of a `.docx` file through `mammoth.extractRawText`, laid out as if it had been
 * pasted (section 8.11). Mammoth ends every paragraph with a blank line; the pasted format
 * reads a blank line as the end of a question. So each paragraph becomes one line, and an
 * empty paragraph (the teacher's blank line) becomes a blank line again.
 */
export class MammothWordExtractor implements WordTextExtractor {
  async extract(file: Buffer): Promise<string> {
    await checkArchive(
      file,
      'File Word quá lớn so với một bộ đề.',
      'File không đọc được. Hãy dùng file Word .docx.',
    );
    let raw: string;
    try {
      raw = (await mammoth.extractRawText({ buffer: file })).value;
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'File không đọc được. Hãy dùng file Word .docx.');
    }
    // A paragraph may also end in a soft line break (Shift+Enter): that is not a blank line.
    return raw
      .replace(/\r\n?/g, '\n')
      .split('\n\n')
      .map((paragraph) => paragraph.replace(/\n+$/, ''))
      .join('\n')
      .trimEnd();
  }
}
