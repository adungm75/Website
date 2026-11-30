import {
  GUIDE_SHEET,
  MAX_IMPORT_FILE_BYTES,
  QUESTION_COLUMNS,
  QUESTION_SHEET,
  TextQuestionReader,
  type DraftDetail,
} from '@app/shared';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext } from '../../test/context';
import { signUpVerified, type Browser } from '../../test/http';
import { createApp } from '../app';

const ctx = createTestContext();
/** The byte order mark Excel writes at the start of a "CSV UTF-8" file. */
const BOM = String.fromCharCode(0xfeff);
const LF = String.fromCharCode(10);
const app = createApp(ctx.container);

let teacher: Browser;
let learner: Browser;
let subjectId: string;

beforeEach(async () => {
  await ctx.reset();
  teacher = await signUpVerified(app, ctx, { email: 'tuan@example.com', name: 'Đào Minh Tuấn' });
  await ctx.prisma.user.update({
    where: { email: 'tuan@example.com' },
    data: { role: 'nguoi_day' },
  });
  learner = await signUpVerified(app, ctx, { email: 'an@example.com', name: 'Nguyễn Văn An' });
  subjectId = (await ctx.prisma.subject.create({ data: { code: 'CNPM', name: 'CNPM' } })).id;
});
afterAll(() => ctx.close());

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A .docx file with one paragraph per string; an empty string is an empty paragraph. */
async function docx(paragraphs: string[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
  );
  const body = paragraphs
    .map((text) =>
      text === ''
        ? '<w:p/>'
        : // A trailing line feed stands for a soft line break (Shift+Enter) ending the paragraph.
          `<w:p><w:r><w:t xml:space="preserve">${escape(text.trimEnd())}</w:t>${
            text.endsWith(LF) ? '<w:br/>' : ''
          }</w:r></w:p>`,
    )
    .join('');
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${body}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function xlsx(rows: ExcelJS.CellValue[][], sheetName = QUESTION_SHEET): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(sheetName);
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await book.xlsx.writeBuffer());
}

const upload = (client: Browser, name: string, file: Buffer) =>
  client
    .post(`/api/imports/file?subjectId=${subjectId}&name=${encodeURIComponent(name)}`)
    .set('Content-Type', 'application/octet-stream')
    .send(file);

const PASTED = [
  'Câu 1. Mô hình nào chia hệ thống thành nhiều bản tăng trưởng?',
  'A. Mô hình thác nước',
  'B. Mô hình phát triển tăng dần',
  'Đáp án: B',
  '',
  'Câu 2. Hoạt động nào thuộc kỹ nghệ yêu cầu?',
  'A) Phỏng vấn người dùng',
  'B) Viết kiểm thử đơn vị',
  'C) Thẩm định yêu cầu',
  'ANSWER: A, C',
  'Điểm: 2',
];

describe('US-44 · reading Word and Excel files into a draft', () => {
  it('reads a Word file exactly as its pasted text', async () => {
    const res = await upload(teacher, 'de-thi.docx', await docx(PASTED)).expect(201);
    const body = res.body as DraftDetail;
    expect(body.source).toBe('word');
    expect(body.original).toBe(PASTED.join('\n'));
    const pasted = new TextQuestionReader().read(PASTED.join('\n'));
    expect(body.questions).toEqual(pasted.questions);
    expect(body.errors).toEqual([]);
    expect(body.questions).toHaveLength(2);
  });

  it('does not read a soft line break at the end of a paragraph as a blank line', async () => {
    const res = await upload(
      teacher,
      'de.docx',
      await docx([`Câu 1. X?${LF}`, 'A. 1', `B. 2${LF}`, 'Đáp án: A']),
    ).expect(201);
    const body = res.body as DraftDetail;
    expect(body.errors).toEqual([]);
    expect(body.questions).toHaveLength(1);
  });

  it('reads the sheet "Câu hỏi" even when another sheet comes first', async () => {
    const book = new ExcelJS.Workbook();
    book.addWorksheet(GUIDE_SHEET).addRow(['Cột', 'Cách ghi']);
    const questions = book.addWorksheet(QUESTION_SHEET);
    questions.addRow([...QUESTION_COLUMNS]);
    questions.addRow(['mot_dap_an', 'X?', '1 | 2', 'B']);
    const file = Buffer.from(await book.xlsx.writeBuffer());
    const body = (await upload(teacher, 'de.xlsx', file).expect(201)).body as DraftDetail;
    expect(body.errors).toEqual([]);
    expect(body.questions).toHaveLength(1);
  });

  it('reports the errors of a Word file on the lines of its text', async () => {
    const res = await upload(
      teacher,
      'de-thi.DOCX',
      await docx(['X?', 'A. 1', 'B. 2', '', 'Y?', 'A. 1', 'B. 2', 'Đáp án: E']),
    ).expect(201);
    expect((res.body as DraftDetail).errors.map((e) => [e.question, e.line])).toEqual([
      [1, 1],
      [2, 8],
    ]);
  });

  it('gives a template with a guide and an example of every type, which reads back cleanly', async () => {
    const res = await teacher
      .get('/api/imports/template.xlsx')
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-disposition']).toContain('mau-nhap-de.xlsx');
    const template = res.body as Buffer;

    const book = new ExcelJS.Workbook();
    await book.xlsx.load(template as unknown as ArrayBuffer);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual([QUESTION_SHEET, GUIDE_SHEET]);

    const read = (await upload(teacher, 'mau.xlsx', template).expect(201)).body as DraftDetail;
    expect(read.source).toBe('excel');
    expect(read.errors).toEqual([]);
    expect(read.questions.map((q) => [q.row, q.draft.type])).toEqual([
      [2, 'mot_dap_an'],
      [3, 'nhieu_dap_an'],
      [4, 'keo_tha'],
      [5, 'keo_tha'],
      [6, 'noi_cap'],
    ]);
  });

  it('reports the errors of a sheet by row', async () => {
    const file = await xlsx([
      [...QUESTION_COLUMNS],
      ['mot_dap_an', 'X?', '1 | 2', 'A'],
      [],
      ['mot_dap_an', 'Y?', '1 | 2', 'D'],
    ]);
    const body = (await upload(teacher, 'cau-hoi.xlsx', file).expect(201)).body as DraftDetail;
    expect(body.questions).toHaveLength(2);
    expect(body.errors).toEqual([
      expect.objectContaining({ question: 2, row: 4, field: 'correct' }),
    ]);
  });

  it('reads a CSV file saved by Excel', async () => {
    const csv = Buffer.from(
      `${BOM}${QUESTION_COLUMNS.join(',')}\nmot_dap_an,"Một, hai?",1 | 2,B\n`,
      'utf8',
    );
    const body = (await upload(teacher, 'cau-hoi.csv', csv).expect(201)).body as DraftDetail;
    expect(body.errors).toEqual([]);
    expect(body.questions[0]?.draft).toMatchObject({ stem: 'Một, hai?', correct: 'b' });
  });

  it('refuses files of another kind, broken or too large, saying why', async () => {
    const pdf = await upload(teacher, 'de.pdf', Buffer.from('%PDF-1.7')).expect(400);
    expect(pdf.body.error.message).toContain('.docx');
    const doc = await upload(teacher, 'de.doc', Buffer.from('xx')).expect(400);
    expect(doc.body.error.message).toContain('lưu lại thành .docx');
    const broken = await upload(teacher, 'de.docx', Buffer.from('not a zip')).expect(400);
    expect(broken.body.error.message).toContain('Word');
    const sheet = await upload(teacher, 'ds.xlsx', await xlsx([['Họ và tên']])).expect(400);
    expect(sheet.body.error.message).toContain('loai');
    const large = await upload(teacher, 'de.docx', Buffer.alloc(MAX_IMPORT_FILE_BYTES + 1)).expect(
      413,
    );
    expect(large.body.error.message).toContain('5 MB');
  });

  it('is closed to learners', async () => {
    await upload(learner, 'de.docx', await docx(PASTED)).expect(403);
    await learner.get('/api/imports/template.xlsx').expect(403);
  });
});
