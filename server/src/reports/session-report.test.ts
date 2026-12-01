import { describe, expect, it } from 'vitest';
import { SessionReportBuilder, type ReportAttempt } from './session-report';

const members = [
  { id: 'an', name: 'Nguyễn Văn An', code: 'SV01' },
  { id: 'binh', name: 'Trần Thị Bình', code: 'SV02' },
  { id: 'cuong', name: 'Lê Văn Cường', code: null },
];
const questions = [
  { id: 'q1', type: 'mot_dap_an' as const, stem: 'Câu một', points: 2 },
  { id: 'q2', type: 'nhieu_dap_an' as const, stem: 'Câu hai', points: 3 },
];

const attempt = ({
  learnerId = 'an',
  ...overrides
}: Partial<ReportAttempt> & { learnerId?: string }): ReportAttempt => ({
  id: 'a',
  learner: { id: learnerId, name: learnerId, code: null },
  attemptNo: 1,
  status: 'da_nop',
  score: 5,
  maxScore: 5,
  submittedAt: new Date('2026-12-01T02:00:00.000Z'),
  submitMethod: 'nguoi_hoc',
  violationCount: 0,
  answers: [],
  violations: [],
  ...overrides,
});

const builder = new SessionReportBuilder();

describe('SessionReportBuilder', () => {
  it('gives every member a row with their latest attempt, and those without one "chua_lam"', () => {
    const report = builder.build({
      members,
      questions,
      attempts: [
        attempt({ id: 'an1', score: 1, attemptNo: 1 }),
        attempt({ id: 'an2', score: 4, attemptNo: 2, submitMethod: 'het_gio', violationCount: 2 }),
        attempt({
          id: 'b1',
          learnerId: 'binh',
          status: 'dang_lam',
          score: null,
          submittedAt: null,
          submitMethod: null,
        }),
      ],
    });
    expect(report.rows.map((row) => [row.learner.id, row.attemptId, row.status])).toEqual([
      ['an', 'an2', 'da_nop'],
      ['binh', 'b1', 'dang_lam'],
      ['cuong', null, 'chua_lam'],
    ]);
    expect(report.rows[0]).toMatchObject({
      score: 4,
      maxScore: 5,
      scale10: 8,
      submittedAt: '2026-12-01T02:00:00.000Z',
      submitMethod: 'het_gio',
      violationCount: 2,
    });
    expect(report.rows[2]).toMatchObject({ score: null, scale10: null, violationCount: 0 });
  });

  it('keeps a learner who has left the class but has an attempt', () => {
    const report = builder.build({
      members: [],
      questions,
      attempts: [attempt({ learner: { id: 'gone', name: 'Đã rời lớp', code: null } })],
    });
    expect(report.rows.map((row) => row.learner.name)).toEqual(['Đã rời lớp']);
    // Never "1 submitted out of 0".
    expect(report.summary).toMatchObject({ members: 1, submitted: 1 });
  });

  it('sums up the submitted attempts on the scale of 10', () => {
    const report = builder.build({
      members,
      questions,
      attempts: [
        attempt({ id: 'a', learnerId: 'an', score: 5 }),
        attempt({
          id: 'b',
          learnerId: 'binh',
          score: 2,
          status: 'bi_dung',
          submitMethod: 'dung_bai',
        }),
        attempt({
          id: 'c',
          learnerId: 'cuong',
          status: 'dang_lam',
          score: null,
          submittedAt: null,
        }),
      ],
    });
    expect(report.summary).toEqual({
      members: 3,
      submitted: 2,
      average10: 7,
      highest10: 10,
      lowest10: 4,
    });
  });

  it('has no average without a submitted attempt', () => {
    const report = builder.build({ members, questions, attempts: [] });
    expect(report.summary).toEqual({
      members: 3,
      submitted: 0,
      average10: null,
      highest10: null,
      lowest10: null,
    });
    expect(report.questions.map((q) => q.correctRate)).toEqual([null, null]);
  });

  it('counts, for each question, the submitted attempts with full points over all submitted', () => {
    const report = builder.build({
      members,
      questions,
      attempts: [
        attempt({
          id: 'a',
          learnerId: 'an',
          answers: [
            { questionId: 'q1', score: 2 },
            { questionId: 'q2', score: 1.5 },
          ],
        }),
        attempt({ id: 'b', learnerId: 'binh', answers: [{ questionId: 'q1', score: 2 }] }),
        attempt({
          id: 'c',
          learnerId: 'cuong',
          answers: [
            { questionId: 'q1', score: 0 },
            { questionId: 'q2', score: 3 },
          ],
        }),
        // Still writing: not counted yet.
        attempt({
          id: 'd',
          learnerId: 'dung',
          status: 'dang_lam',
          answers: [{ questionId: 'q1', score: null }],
        }),
      ],
    });
    expect(report.questions).toEqual([
      {
        questionId: 'q1',
        position: 1,
        type: 'mot_dap_an',
        stem: 'Câu một',
        points: 2,
        answered: 3,
        correct: 2,
        correctRate: 2 / 3,
      },
      {
        questionId: 'q2',
        position: 2,
        type: 'nhieu_dap_an',
        stem: 'Câu hai',
        points: 3,
        answered: 2,
        correct: 1,
        correctRate: 1 / 3,
      },
    ]);
  });

  it('reports the standing violations by type, the dismissed ones and the stopped attempts', () => {
    const report = builder.build({
      members,
      questions,
      attempts: [
        attempt({
          id: 'a',
          violations: [
            { type: '04', counted: true, handling: 'chua' },
            { type: '04', counted: true, handling: 'da_go' },
            { type: '01', counted: true, handling: 'chua' },
            // Recorded only: not part of the report.
            { type: '05', counted: false, handling: 'chua' },
          ],
        }),
        attempt({
          id: 'b',
          learnerId: 'binh',
          status: 'bi_dung',
          violations: [{ type: '04', counted: true, handling: 'chua' }],
        }),
      ],
    });
    expect(report.violations).toEqual({
      counted: 3,
      dismissed: 1,
      stopped: 1,
      byType: [
        { type: '04', count: 2 },
        { type: '01', count: 1 },
      ],
    });
  });
});
