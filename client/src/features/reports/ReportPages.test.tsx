import type { ClassSummary, SessionResults, Term, TermReport } from '@app/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });
const TERM: Term = {
  id: 't1',
  academicYearId: 'y1',
  academicYearName: '2026–2027',
  name: 'Học kì 1',
  startDate: '2026-08-01',
  endDate: '2027-01-17',
  status: 'dang_hoc',
};
const SUBJECT = { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' };
const classOf = (id: string, name: string): ClassSummary => ({
  id,
  termId: 't1',
  name,
  subject: SUBJECT,
  teacher: { id: 'gv', name: 'Đào Minh Tuấn' },
  joinCode: 'K7M2Q9XA',
  memberCount: 2,
  createdAt: '2026-11-16T03:00:00.000Z',
});

const RESULTS: SessionResults = {
  session: {
    id: 'ca1',
    title: 'Giữa kì',
    classroomName: 'Nhóm 01',
    examTitle: 'Đề giữa kì',
    openAt: '2026-12-01T01:00:00.000Z',
    closeAt: '2026-12-01T02:00:00.000Z',
    state: 'da_ket_thuc',
  },
  summary: { members: 2, submitted: 1, average10: 7.5, highest10: 7.5, lowest10: 7.5 },
  rows: [
    {
      learner: { id: 'an', name: 'Nguyễn Văn An', code: 'SV01' },
      attemptId: 'a1',
      attemptNo: 1,
      status: 'da_nop',
      score: 3,
      maxScore: 4,
      scale10: 7.5,
      submittedAt: '2026-12-01T01:40:00.000Z',
      submitMethod: 'het_gio',
      violationCount: 2,
    },
    {
      learner: { id: 'binh', name: 'Trần Thị Bình', code: null },
      attemptId: null,
      attemptNo: null,
      status: 'chua_lam',
      score: null,
      maxScore: null,
      scale10: null,
      submittedAt: null,
      submitMethod: null,
      violationCount: 0,
    },
  ],
  questions: [
    {
      questionId: 'q1',
      position: 1,
      type: 'mot_dap_an',
      stem: 'Mô hình thác nước có mấy giai đoạn?',
      points: 1,
      answered: 1,
      correct: 1,
      correctRate: 2 / 3,
    },
  ],
  violations: { counted: 2, dismissed: 1, stopped: 0, byType: [{ type: '04', count: 2 }] },
};

const REPORT: TermReport = {
  sessions: [
    {
      id: 'ca1',
      title: 'Giữa kì',
      classroom: { id: 'c1', name: 'Nhóm 01' },
      openAt: '2026-12-01T01:00:00.000Z',
      state: 'da_ket_thuc',
      summary: { members: 2, submitted: 1, average10: 7.5, highest10: 7.5, lowest10: 7.5 },
      violations: 2,
    },
  ],
  summary: {
    sessions: 1,
    submitted: 1,
    average10: 7.5,
    highest10: 7.5,
    lowest10: 7.5,
    violations: 2,
  },
};

describe('session results G9 (US-50)', () => {
  it('shows the score table, the rate of each question, the violations and the export', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1/results': RESULTS,
    });
    renderApp('/gv/ca-thi/ca1/ket-qua');

    expect(await screen.findByRole('heading', { name: 'Giữa kì · Nhóm 01' })).toBeInTheDocument();
    expect(screen.getByText('Đã nộp 1/2')).toBeInTheDocument();
    expect(screen.getByText('Trung bình 7,5')).toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'Bảng điểm' });
    const [, first, second] = within(table).getAllByRole('row');
    expect(first).toHaveTextContent(/SV01.*Nguyễn Văn An.*Đã nộp.*3\/4.*7,5.*08:40.*Hết giờ.*2/);
    expect(second).toHaveTextContent(/Trần Thị Bình.*Chưa làm/);

    const questions = screen.getByRole('region', { name: 'Tỷ lệ đúng từng câu' });
    expect(within(questions).getByText('Mô hình thác nước có mấy giai đoạn?')).toBeInTheDocument();
    expect(within(questions).getByText('67%')).toBeInTheDocument();

    const violations = screen.getByRole('region', { name: 'Báo cáo vi phạm' });
    expect(within(violations).getByText('Chuyển sang tab khác')).toBeInTheDocument();
    expect(within(violations).getByText(/1 vi phạm đã gỡ/)).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /Xuất Excel/ })).toHaveAttribute(
      'href',
      '/api/sessions/ca1/results.xlsx',
    );
  });

  it('offers a retry when the results cannot be loaded', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1/results': () => apiError(500, 'INTERNAL', 'Máy chủ gặp sự cố.'),
    });
    renderApp('/gv/ca-thi/ca1/ket-qua');
    expect(await screen.findByText('Không tải được kết quả ca thi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });
});

describe('report by term and class G9 (US-50)', () => {
  it('sums up the term, narrows to one class and links each session to its results', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes': [classOf('c1', 'Nhóm 01'), classOf('c2', 'Nhóm 02')],
      'GET /api/reports': REPORT,
    });
    renderApp('/gv/bao-cao');
    const click = userEvent.setup();

    const link = await screen.findByRole('link', { name: /Giữa kì/ });
    expect(link).toHaveAttribute('href', '/gv/ca-thi/ca1/ket-qua');
    expect(screen.getByText('1 ca thi')).toBeInTheDocument();
    expect(api.callsTo('GET /api/reports')[0]?.path).toBe('/api/reports?termId=t1');

    await click.selectOptions(screen.getByLabelText('Lớp học phần'), 'c2');
    await waitFor(() =>
      expect(api.callsTo('GET /api/reports').at(-1)?.path).toBe(
        '/api/reports?termId=t1&classId=c2',
      ),
    );
  });

  it('says when the term has no session to report', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes': [],
      'GET /api/reports': { ...REPORT, sessions: [] },
    });
    renderApp('/gv/bao-cao');
    expect(await screen.findByText('Chưa có ca thi nào trong phạm vi này')).toBeInTheDocument();
  });
});
