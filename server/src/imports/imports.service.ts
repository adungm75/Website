import {
  MAX_IMPORT_QUESTIONS,
  QUESTION_SHEET,
  type ImportFileResult,
  type QuestionReader,
} from '@app/shared';
import { AppError } from '../common/errors';
import type { Cell, WorkbookReader } from '../common/workbook';
import type { QuestionTemplate } from './question-template';
import type { WordTextExtractor } from './word-reader';

type Format = 'docx' | 'xlsx' | 'csv';

const invalid = (message: string) => new AppError(400, 'VALIDATION_ERROR', message);

/** The format of a file from its name; old Word and Excel files are named so they can be saved again. */
function formatOf(name: string): Format {
  const extension = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  if (extension === 'docx' || extension === 'xlsx' || extension === 'csv') return extension;
  if (extension === 'doc') {
    throw invalid('File .doc đời cũ không đọc được. Hãy mở bằng Word và lưu lại thành .docx.');
  }
  if (extension === 'xls') {
    throw invalid('File .xls đời cũ không đọc được. Hãy mở bằng Excel và lưu lại thành .xlsx.');
  }
  throw invalid('Chỉ nhận file Word (.docx), Excel (.xlsx) hoặc .csv.');
}

/** Reading questions from a text or a file (G4, section 8.11); drafts are stored by DraftsService. */
export class ImportsService {
  constructor(
    private readonly textReader: QuestionReader<string>,
    private readonly sheetReader: QuestionReader<Cell[][]>,
    private readonly words: WordTextExtractor,
    private readonly sheets: WorkbookReader,
    private readonly template: QuestionTemplate,
  ) {}

  /** Reads a Word, Excel or CSV file the way pasting its text would. */
  async readFile(name: string, file: Buffer): Promise<ImportFileResult> {
    const format = formatOf(name);
    if (file.length === 0) throw invalid('File rỗng.');
    if (format === 'docx') {
      const text = await this.words.extract(file);
      return { source: 'word', original: text, ...this.readText(text) };
    }
    const cells =
      format === 'csv'
        ? await this.sheets.readCsv(file)
        : await this.sheets.readSheet(file, QUESTION_SHEET);
    // Line n of the original is row n of the sheet, so a row number points into it.
    const original = cells
      .map((row) =>
        row
          .map((cell) => (cell instanceof Date ? cell.toISOString() : String(cell ?? '')))
          .join('\t'),
      )
      .join('\n')
      .trimEnd();
    return { source: 'excel', original, ...this.sheetReader.read(cells) };
  }

  /** The text reader, refusing more questions than one import may hold. */
  readText(text: string) {
    const result = this.textReader.read(text);
    if (result.questions.length > MAX_IMPORT_QUESTIONS) {
      throw invalid(
        `Mỗi lần nhập tối đa ${MAX_IMPORT_QUESTIONS} câu. Hãy chia nội dung thành nhiều phần.`,
      );
    }
    return result;
  }

  templateFile(): Promise<Buffer> {
    return this.template.build();
  }
}
