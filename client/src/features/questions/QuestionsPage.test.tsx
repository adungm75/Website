import type { BankQuestion, BankQuestionList, QuestionDraft, Subject } from '@app/shared';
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
const SUBJECTS: Subject[] = [
  { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' },
  { id: 's2', code: 'CSDL', name: 'Cơ sở dữ liệu' },
];
const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));

const question = (
  id: string,
  draft: QuestionDraft,
  extra: Partial<BankQuestion> = {},
): BankQuestion => ({
  id,
  subjectId: 's1',
  source: 'soan_tay',
  createdBy: { id: 'gv', name: 'Đào Minh Tuấn' },
  createdAt: '2026-11-16T03:00:00.000Z',
  canEdit: true,
  examCount: 0,
  draft,
  ...extra,
});

const Q1 = question('q1', {
  type: 'mot_dap_an',
  stem: 'Mô hình thác nước có mấy giai đoạn?',
  options: opts('a', 'b'),
  correct: 'b',
  points: 1,
  chapter: 'Chương 1',
  difficulty: 'de',
});
const Q2 = question(
  'q2',
  {
    type: 'noi_cap',
    stem: 'Nối mẫu với mục đích.',
    left: opts('l1', 'l2'),
    right: opts('r1', 'r2'),
    correct: { l1: 'r2', l2: 'r1' },
    points: 2,
  },
  { createdBy: { id: 'gv2', name: 'Lê Thị Lan' }, canEdit: false, examCount: 1 },
);

const list = (items: BankQuestion[], chapters = ['Chương 1']): BankQuestionList => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  chapters,
});

const row = async (text: string) => (await screen.findByText(text)).closest('li')!;

describe('question bank (G3, US-17)', () => {
  it('lists the bank of the chosen subject and filters it', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([Q1, Q2]),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    const first = await row('Mô hình thác nước có mấy giai đoạn?');
    expect(within(first).getByText('Một đáp án')).toBeInTheDocument();
    expect(within(first).getByText(/1 điểm · Chương 1 · Dễ · Đào Minh Tuấn/)).toBeInTheDocument();
    const second = await row('Nối mẫu với mục đích.');
    expect(within(second).getByText('Đã dùng trong 1 đề')).toBeInTheDocument();
    expect(within(second).queryByRole('button', { name: /Sửa/ })).toBeNull();
    expect(within(second).queryByRole('button', { name: /Xóa/ })).toBeNull();

    await click.selectOptions(screen.getByLabelText('Chương'), 'Chương 1');
    await click.selectOptions(screen.getByLabelText('Độ khó'), 'kho');
    await click.selectOptions(screen.getByLabelText('Loại câu'), 'noi_cap');
    await click.selectOptions(screen.getByLabelText('Nguồn'), 'ai');
    await waitFor(() =>
      expect(api.callsTo('GET /api/questions').at(-1)?.path).toBe(
        '/api/questions?subjectId=s1&page=1&pageSize=20&chapter=Ch%C6%B0%C6%A1ng+1&difficulty=kho&type=noi_cap&source=ai',
      ),
    );

    await click.selectOptions(screen.getByLabelText('Môn học'), 's2');
    await waitFor(() =>
      expect(api.callsTo('GET /api/questions').at(-1)?.path).toBe(
        '/api/questions?subjectId=s2&page=1&pageSize=20',
      ),
    );
  });

  it('keeps the preview working when the kind changes after an answer was tried in it', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([]),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Thêm câu hỏi' }));
    const form = screen.getByRole('form', { name: 'Thêm câu hỏi' });
    await click.type(within(form).getByLabelText('Lựa chọn 1'), 'Hai');
    const preview = within(form).getByRole('region', { name: 'Xem trước' });
    await click.click(within(preview).getAllByRole('radio')[0]!);
    for (const kind of ['sap_xep', 'dien_cho_trong', 'noi_cap', 'nhieu_dap_an']) {
      await click.selectOptions(within(form).getByLabelText('Loại câu'), kind);
      expect(within(form).getByRole('region', { name: 'Xem trước' })).toBeInTheDocument();
    }
  });

  it('writes a one-answer question with a preview that shows no answer', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([]),
      'POST /api/questions': (call) =>
        Response.json(question('new', (call.body as { draft: QuestionDraft }).draft), {
          status: 201,
        }),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Thêm câu hỏi' }));
    const form = screen.getByRole('form', { name: 'Thêm câu hỏi' });
    await click.type(within(form).getByLabelText('Nội dung câu hỏi'), 'Scrum có mấy vai trò?');
    await click.type(within(form).getByLabelText('Lựa chọn 1'), 'Hai');
    await click.type(within(form).getByLabelText('Lựa chọn 2'), 'Ba');
    await click.click(within(form).getByLabelText('Lựa chọn 2 là đáp án đúng'));

    const preview = within(form).getByRole('region', { name: 'Xem trước' });
    expect(within(preview).getByText('Scrum có mấy vai trò?')).toBeInTheDocument();
    expect(within(preview).getByText('Ba')).toBeInTheDocument();
    // The preview radios belong to the learner's view: none is ticked as the right answer.
    for (const radio of within(preview).getAllByRole('radio')) expect(radio).not.toBeChecked();

    await click.click(within(form).getByRole('button', { name: 'Lưu câu hỏi' }));
    await waitFor(() =>
      expect(api.callsTo('POST /api/questions')[0]?.body).toEqual({
        subjectId: 's1',
        draft: {
          type: 'mot_dap_an',
          stem: 'Scrum có mấy vai trò?',
          options: [
            { id: 'a', text: 'Hai' },
            { id: 'b', text: 'Ba' },
          ],
          correct: 'b',
          points: 1,
        },
      }),
    );
    expect(await screen.findByRole('button', { name: 'Thêm câu hỏi' })).toBeInTheDocument();
  });

  it('shows the mistakes of a question before sending it', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([]),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Thêm câu hỏi' }));
    const form = screen.getByRole('form', { name: 'Thêm câu hỏi' });
    await click.click(within(form).getByRole('button', { name: 'Lưu câu hỏi' }));

    expect(within(form).getByText('Nội dung câu hỏi không được trống.')).toBeInTheDocument();
    expect(within(form).getAllByText('Lựa chọn không được trống.').length).toBeGreaterThan(0);
    expect(api.callsTo('POST /api/questions')).toHaveLength(0);
  });

  it('warns about a duplicate and adds it anyway when asked', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([Q1]),
      'POST /api/questions': (call) =>
        (call.body as { force?: boolean }).force
          ? Response.json(question('new', Q1.draft), { status: 201 })
          : apiError(409, 'DUPLICATE_QUESTION', 'Ngân hàng của môn này đã có câu cùng nội dung.', {
              duplicateOf: { id: 'q1', stem: Q1.draft.stem },
            }),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Thêm câu hỏi' }));
    const form = screen.getByRole('form', { name: 'Thêm câu hỏi' });
    await click.type(within(form).getByLabelText('Nội dung câu hỏi'), Q1.draft.stem);
    await click.type(within(form).getByLabelText('Lựa chọn 1'), 'Bốn');
    await click.type(within(form).getByLabelText('Lựa chọn 2'), 'Năm');
    await click.click(within(form).getByLabelText('Lựa chọn 1 là đáp án đúng'));
    await click.click(within(form).getByRole('button', { name: 'Lưu câu hỏi' }));

    const warning = await within(form).findByRole('alert');
    expect(warning).toHaveTextContent('Ngân hàng của môn này đã có câu cùng nội dung');
    await click.click(within(warning).getByRole('button', { name: 'Vẫn thêm' }));
    await waitFor(() =>
      expect(api.callsTo('POST /api/questions')[1]?.body).toMatchObject({ force: true }),
    );
  });

  it('opens a matching question with its pairs and saves the change', async () => {
    const own = {
      ...Q2,
      canEdit: true,
      createdBy: { id: 'gv', name: 'Đào Minh Tuấn' },
      examCount: 0,
    };
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([own]),
      'PATCH /api/questions/q2': (call) =>
        question('q2', (call.body as { draft: QuestionDraft }).draft),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    await click.click(
      within(await row('Nối mẫu với mục đích.')).getByRole('button', { name: 'Sửa câu hỏi' }),
    );
    const form = screen.getByRole('form', { name: 'Sửa câu hỏi' });
    expect(within(form).getByLabelText('Loại câu')).toHaveValue('noi_cap');
    expect(within(form).getByLabelText('Cột trái, cặp 1')).toHaveValue('Lựa chọn l1');
    expect(within(form).getByLabelText('Cột phải, cặp 1')).toHaveValue('Lựa chọn r2');
    await click.clear(within(form).getByLabelText('Cột phải, cặp 2'));
    await click.type(within(form).getByLabelText('Cột phải, cặp 2'), 'Mới');
    await click.click(within(form).getByRole('button', { name: 'Lưu câu hỏi' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/questions/q2')[0]?.body).toEqual({
        draft: {
          type: 'noi_cap',
          stem: 'Nối mẫu với mục đích.',
          left: opts('l1', 'l2'),
          right: [
            { id: 'r2', text: 'Lựa chọn r2' },
            { id: 'r1', text: 'Mới' },
          ],
          correct: { l1: 'r2', l2: 'r1' },
          points: 2,
        },
      }),
    );
  });

  it('saves a matching question with a distractor', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([]),
      'POST /api/questions': (call) =>
        Response.json(question('new', (call.body as { draft: QuestionDraft }).draft), {
          status: 201,
        }),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Thêm câu hỏi' }));
    const form = screen.getByRole('form', { name: 'Thêm câu hỏi' });
    await click.selectOptions(within(form).getByLabelText('Loại câu'), 'noi_cap');
    await click.type(within(form).getByLabelText('Nội dung câu hỏi'), 'Nối');
    for (const [label, text] of [
      ['Cột trái, cặp 1', 'A'],
      ['Cột phải, cặp 1', '1'],
      ['Cột trái, cặp 2', 'B'],
      ['Cột phải, cặp 2', '2'],
    ]) {
      await click.type(within(form).getByLabelText(label!), text!);
    }
    await click.click(within(form).getByRole('button', { name: 'Thêm mục gây nhiễu' }));
    await click.type(within(form).getByLabelText('Mục gây nhiễu ở cột phải 1'), '3');
    await click.click(within(form).getByRole('button', { name: 'Lưu câu hỏi' }));

    await waitFor(() => expect(api.callsTo('POST /api/questions')).toHaveLength(1));
    const draft = (api.callsTo('POST /api/questions')[0]!.body as { draft: QuestionDraft }).draft;
    expect(draft.type === 'noi_cap' && draft.right.map((item) => item.id)).toEqual([
      'r1',
      'r2',
      'r3',
    ]);
  });

  it('deletes a question after a confirmation', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': list([Q1]),
      'DELETE /api/questions/q1': () => {
        api.reply('GET /api/questions', list([]));
        return new Response(null, { status: 204 });
      },
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();

    await click.click(
      within(await row(Q1.draft.stem)).getByRole('button', { name: 'Xóa câu hỏi' }),
    );
    await click.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Xóa' }),
    );
    expect(await screen.findByText('Chưa có câu hỏi nào')).toBeInTheDocument();
  });

  it('asks for a subject first when there is none', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/subjects': [] });
    renderApp('/gv/cau-hoi');
    expect(await screen.findByText('Chưa có môn học nào')).toBeInTheDocument();
  });

  it('offers a retry when the bank cannot be loaded', async () => {
    let fail = true;
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/questions': () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.') : list([Q1]),
    });
    renderApp('/gv/cau-hoi');
    const click = userEvent.setup();
    const alert = await screen.findByRole('alert');
    fail = false;
    await click.click(within(alert).getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(Q1.draft.stem)).toBeInTheDocument();
  });
});
