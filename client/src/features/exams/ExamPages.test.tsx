import type {
  BankQuestion,
  BankQuestionList,
  ExamDetail,
  ExamSummary,
  QuestionDraft,
  Subject,
} from '@app/shared';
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
const SUBJECTS: Subject[] = [{ id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' }];

const question = (id: string, stem: string, points = 1): BankQuestion => ({
  id,
  subjectId: 's1',
  source: 'soan_tay',
  createdBy: { id: 'gv', name: 'Đào Minh Tuấn' },
  createdAt: '2026-11-16T03:00:00.000Z',
  canEdit: true,
  examCount: 0,
  draft: {
    type: 'mot_dap_an',
    stem,
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correct: 'a',
    points,
    chapter: 'Chương 1',
  } as QuestionDraft,
});
const Q1 = question('q1', 'Mô hình thác nước có mấy giai đoạn?', 2);
const Q2 = question('q2', 'Scrum có mấy vai trò?');
const Q3 = question('q3', 'UML là gì?', 1.5);

const bank = (items: BankQuestion[]): BankQuestionList => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 10,
  chapters: ['Chương 1'],
});

const SUMMARY: ExamSummary = {
  id: 'e1',
  subject: { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' },
  title: 'Kiểm tra giữa kì',
  status: 'nhap',
  questionCount: 2,
  totalPoints: 3,
  createdBy: { id: 'gv', name: 'Đào Minh Tuấn' },
  createdAt: '2026-11-16T03:00:00.000Z',
  locked: false,
};
const EXAM: ExamDetail = {
  ...SUMMARY,
  description: null,
  items: [
    { points: 2, inBank: true, question: Q1 },
    { points: 1, inBank: true, question: Q2 },
  ],
};

describe('exam list (G6, US-20)', () => {
  it('lists the exams and duplicates one into a new draft', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams': [SUMMARY, { ...SUMMARY, id: 'e2', title: 'Cuối kì', locked: true }],
      'POST /api/exams/e2/duplicate': Response.json(
        { ...EXAM, id: 'e3', title: 'Cuối kì (bản sao)' },
        { status: 201 },
      ),
      'GET /api/exams/e3': { ...EXAM, id: 'e3', title: 'Cuối kì (bản sao)' },
      'GET /api/questions': bank([]),
    });
    const { router } = renderApp('/gv/de-thi');
    const click = userEvent.setup();

    const row = (await screen.findByRole('link', { name: 'Cuối kì' })).closest('li')!;
    expect(within(row).getByText('Đã có ca thi bắt đầu')).toBeInTheDocument();
    expect(screen.getAllByText(/Công nghệ phần mềm · 2 câu · 3 điểm/)).toHaveLength(2);

    await click.click(within(row).getByRole('button', { name: 'Nhân bản Cuối kì' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/gv/de-thi/e3'));
    expect(api.callsTo('POST /api/exams/e2/duplicate')).toHaveLength(1);
    expect(await screen.findByRole('heading', { name: 'Cuối kì (bản sao)' })).toBeInTheDocument();
  });

  it('creates an exam and opens it', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams': [],
      'GET /api/subjects': SUBJECTS,
      'POST /api/exams': Response.json({ ...EXAM, items: [] }, { status: 201 }),
      'GET /api/exams/e1': { ...EXAM, items: [] },
      'GET /api/questions': bank([]),
    });
    const { router } = renderApp('/gv/de-thi');
    const click = userEvent.setup();

    expect(await screen.findByText('Chưa có đề thi nào')).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: 'Tạo đề' }));
    const form = screen.getByRole('form', { name: 'Tạo đề thi' });
    await click.type(within(form).getByLabelText('Tên đề'), 'Kiểm tra giữa kì');
    await waitFor(() => expect(within(form).getByLabelText('Môn học')).toBeEnabled());
    await click.selectOptions(within(form).getByLabelText('Môn học'), 's1');
    await click.click(within(form).getByRole('button', { name: 'Tạo và soạn câu' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/gv/de-thi/e1'));
    expect(api.callsTo('POST /api/exams')[0]?.body).toEqual({
      title: 'Kiểm tra giữa kì',
      subjectId: 's1',
    });
  });
});

describe('exam editor (G6, US-20)', () => {
  it('adds a question from the bank, changes points and order, and saves the whole list', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams/e1': EXAM,
      'GET /api/questions': bank([Q1, Q2, Q3]),
      'PATCH /api/exams/e1': EXAM,
    });
    renderApp('/gv/de-thi/e1');
    const click = userEvent.setup();

    expect(await screen.findByText('2 câu · Tổng 3 điểm')).toBeInTheDocument();
    const picker = await screen.findByRole('list', { name: 'Câu trong ngân hàng' });
    // Questions already in the exam cannot be added twice.
    expect(
      within(picker).getByRole('button', { name: `Thêm vào đề: ${Q1.draft.stem}` }),
    ).toBeDisabled();
    await click.click(
      within(picker).getByRole('button', { name: `Thêm vào đề: ${Q3.draft.stem}` }),
    );
    expect(screen.getByText('3 câu · Tổng 4.5 điểm')).toBeInTheDocument();

    const points = screen.getByLabelText('Điểm câu 2');
    await click.clear(points);
    await click.type(points, '0,5');
    await click.click(screen.getByRole('button', { name: 'Đưa câu 3 lên' }));
    expect(screen.getByText('Có thay đổi chưa lưu.')).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: 'Lưu đề' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/exams/e1')[0]?.body).toEqual({
        items: [
          { questionId: 'q1', points: 2 },
          { questionId: 'q3', points: 1.5 },
          { questionId: 'q2', points: 0.5 },
        ],
      }),
    );
  });

  it('draws questions at random into the list, and says what is missing', async () => {
    let refuse = false;
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams/e1': EXAM,
      'GET /api/questions': bank([]),
      'POST /api/exams/e1/random-pick': () =>
        refuse
          ? apiError(
              409,
              'NOT_ENOUGH_QUESTIONS',
              'Ngân hàng chỉ có 1 câu khớp điều kiện, còn thiếu 4 câu.',
              { wanted: 5, available: 1, missing: 4 },
            )
          : { questions: [Q3] },
    });
    renderApp('/gv/de-thi/e1');
    const click = userEvent.setup();

    const form = await screen.findByRole('form', { name: 'Rút ngẫu nhiên' });
    const count = within(form).getByLabelText('Số câu');
    await click.clear(count);
    await click.type(count, '1');
    await click.selectOptions(within(form).getByLabelText('Chương'), 'Chương 1');
    await click.click(within(form).getByRole('button', { name: 'Rút và thêm vào đề' }));

    expect(await screen.findByText('3 câu · Tổng 4.5 điểm')).toBeInTheDocument();
    expect(api.callsTo('POST /api/exams/e1/random-pick')[0]?.body).toEqual({
      count: 1,
      chapter: 'Chương 1',
      exclude: ['q1', 'q2'],
    });

    refuse = true;
    await click.clear(count);
    await click.type(count, '5');
    await click.click(within(form).getByRole('button', { name: 'Rút và thêm vào đề' }));
    expect(
      await within(form).findByText('Ngân hàng chỉ có 1 câu khớp điều kiện, còn thiếu 4 câu.'),
    ).toBeInTheDocument();
  });

  it('shows the row a refused save points at', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams/e1': EXAM,
      'GET /api/questions': bank([]),
      'PATCH /api/exams/e1': apiError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
        { path: 'items.1.points', message: 'Điểm phải lớn hơn 0.' },
      ]),
    });
    renderApp('/gv/de-thi/e1');
    const click = userEvent.setup();

    await click.clear(await screen.findByLabelText('Điểm câu 2'));
    await click.click(screen.getByRole('button', { name: 'Lưu đề' }));
    expect(await screen.findByText('Điểm phải lớn hơn 0.')).toBeInTheDocument();
    expect(screen.getByLabelText('Điểm câu 2')).toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps the questions of a locked exam as they are and offers a copy', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams/e1': { ...EXAM, locked: true },
      'POST /api/exams/e1/duplicate': Response.json(
        { ...EXAM, id: 'e9', title: 'Kiểm tra giữa kì (bản sao)' },
        { status: 201 },
      ),
      'GET /api/exams/e9': { ...EXAM, id: 'e9', title: 'Kiểm tra giữa kì (bản sao)' },
      'GET /api/questions': bank([]),
    });
    const { router } = renderApp('/gv/de-thi/e1');
    const click = userEvent.setup();

    expect(await screen.findByText(/Hãy nhân bản đề để sửa trên bản sao/)).toBeInTheDocument();
    expect(screen.getByLabelText('Điểm câu 1')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Bỏ câu/ })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Rút ngẫu nhiên' })).toBeNull();

    await click.click(screen.getByRole('button', { name: 'Nhân bản' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/gv/de-thi/e9'));
    expect(
      await screen.findByRole('heading', { name: 'Kiểm tra giữa kì (bản sao)' }),
    ).toBeVisible();
    expect(screen.getByLabelText('Điểm câu 1')).toBeEnabled();
  });

  it('shows an exam of another teacher as refused, without a retry', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/exams/e1': apiError(403, 'FORBIDDEN', 'Bạn không có quyền với đề thi này.'),
    });
    renderApp('/gv/de-thi/e1');
    expect(await screen.findByText('Bạn không có quyền với đề thi này.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });
});
