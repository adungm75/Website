import {
  RESULT_STATUS_LABELS,
  SUBMIT_METHOD_LABELS,
  VIOLATION_LABELS,
  type SchoolType,
  type SessionResults,
} from '@app/shared';
import ExcelJS from 'exceljs';

/** The learner's code as the school calls it (section 4). */
const CODE_LABELS: Record<SchoolType, string> = {
  dai_hoc: 'Mã sinh viên',
  pho_thong: 'Mã học sinh',
};

const SCORE_COLUMNS = [
  ['STT', 6],
  ['', 14],
  ['Họ tên', 28],
  ['Trạng thái', 12],
  ['Lần làm', 8],
  ['Điểm', 8],
  ['Điểm tối đa', 11],
  ['Thang 10', 9],
  ['Giờ nộp', 18],
  ['Cách nộp', 15],
  ['Số vi phạm', 11],
] as const;

/** G9 (US-50 criterion 2): the score table of a session as an `.xlsx` file. */
export class ResultsWorkbook {
  async build(
    results: SessionResults,
    school: { schoolType: SchoolType; timeZone: string },
  ): Promise<Buffer> {
    const book = new ExcelJS.Workbook();
    this.scores(book, results, school);
    this.questions(book, results);
    this.violations(book, results);
    return Buffer.from(await book.xlsx.writeBuffer());
  }

  /** `01/12/2026 09:05` at the school. */
  private format(iso: string, timeZone: string): string {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(new Date(iso))
        .map((part) => [part.type, part.value]),
    );
    return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
  }

  /**
   * The school's wall time as an Excel date, so that the column sorts and filters as dates.
   * Excel has no time zone: the cell holds the wall time written as if it were UTC.
   */
  private wallDate(iso: string, timeZone: string): Date {
    const [day, month, year, hour, minute] = this.format(iso, timeZone)
      .split(/[/ :]/)
      .map(Number) as [number, number, number, number, number];
    return new Date(Date.UTC(year, month - 1, day, hour, minute));
  }

  private scores(
    book: ExcelJS.Workbook,
    { session, rows }: SessionResults,
    school: { schoolType: SchoolType; timeZone: string },
  ) {
    const sheet = book.addWorksheet('Bảng điểm');
    sheet.addRow([`${session.title} · ${session.classroomName}`]).font = { bold: true };
    sheet.addRow([`Đề: ${session.examTitle} · Mở ${this.format(session.openAt, school.timeZone)}`]);
    sheet.addRow([]);
    sheet.addRow(
      SCORE_COLUMNS.map(([name], index) => (index === 1 ? CODE_LABELS[school.schoolType] : name)),
    ).font = { bold: true };
    rows.forEach((row, index) =>
      sheet.addRow([
        index + 1,
        row.learner.code ?? '',
        row.learner.name,
        RESULT_STATUS_LABELS[row.status],
        row.attemptNo ?? '',
        row.score ?? '',
        row.maxScore ?? '',
        row.scale10 ?? '',
        row.submittedAt ? this.wallDate(row.submittedAt, school.timeZone) : '',
        row.submitMethod ? SUBMIT_METHOD_LABELS[row.submitMethod] : '',
        row.violationCount,
      ]),
    );
    SCORE_COLUMNS.forEach(([, width], index) => (sheet.getColumn(index + 1).width = width));
    sheet.getColumn(9).numFmt = 'dd/mm/yyyy hh:mm';
    sheet.views = [{ state: 'frozen', ySplit: 4 }];
  }

  private questions(book: ExcelJS.Workbook, { questions }: SessionResults) {
    const sheet = book.addWorksheet('Từng câu');
    sheet.addRow([
      'Câu',
      'Nội dung',
      'Điểm',
      'Số bài trả lời',
      'Số bài đúng',
      'Tỷ lệ đúng (%)',
    ]).font = { bold: true };
    for (const question of questions) {
      sheet.addRow([
        question.position,
        question.stem,
        question.points,
        question.answered,
        question.correct,
        question.correctRate === null ? '' : Math.round(question.correctRate * 1000) / 10,
      ]);
    }
    [6, 70, 8, 14, 12, 14].forEach((width, index) => (sheet.getColumn(index + 1).width = width));
  }

  private violations(book: ExcelJS.Workbook, { violations }: SessionResults) {
    const sheet = book.addWorksheet('Vi phạm');
    sheet.addRow(['Hành vi', 'Số lần được tính']).font = { bold: true };
    for (const { type, count } of violations.byType) {
      sheet.addRow([VIOLATION_LABELS[type], count]);
    }
    sheet.addRow([]);
    sheet.addRow(['Vi phạm đã gỡ', violations.dismissed]);
    sheet.addRow(['Bài bị dừng', violations.stopped]);
    [40, 16].forEach((width, index) => (sheet.getColumn(index + 1).width = width));
  }
}
