import type { DraftDetail } from '@app/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });
const opts = [
  { id: 'a', text: 'Một' },
  { id: 'b', text: 'Hai' },
];

const WITH_ERROR: DraftDetail = {
  id: 'd1',
  subject: { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' },
  source: 'dan',
  status: 'nhap',
  original: 'Câu 1. X?\nA. Một\nB. Hai\nĐáp án: B\n\nCâu 2. Y?\nA. Một\nB. Hai\nĐáp án: E',
  questions: [
    { line: 1, draft: { type: 'mot_dap_an', stem: 'X?', options: opts, correct: 'b', points: 1 } },
    { line: 6, draft: { type: 'mot_dap_an', stem: 'Y?', options: opts, correct: '', points: 1 } },
  ],
  errors: [
    {
      question: 2,
      line: 9,
      field: 'correct',
      message: 'Đáp án E không có trong các lựa chọn.',
    },
  ],
  duplicates: [{ question: 1, duplicateOf: { bankQuestionId: 'q9' } }],
  examId: null,
  createdAt: '2026-12-01T03:00:00.000Z',
};

const FIXED: DraftDetail = {
  ...WITH_ERROR,
  questions: [
    WITH_ERROR.questions[0]!,
    { line: 6, draft: { type: 'mot_dap_an', stem: 'Y?', options: opts, correct: 'a', points: 1 } },
  ],
  errors: [],
};

describe('draft preview (G4, US-45)', () => {
  it('shows the original with its wrong line next to the cards, and keeps "Tạo đề" off', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/drafts/d1': WITH_ERROR });
    renderApp('/gv/nhap-de/d1');

    expect(await screen.findByText('1 câu hợp lệ · 1 câu lỗi · 1 câu trùng')).toBeInTheDocument();
    const original = screen.getByRole('region', { name: 'Văn bản gốc' });
    const lines = within(original).getAllByRole('listitem');
    expect(lines).toHaveLength(9);
    expect(lines[8]).toHaveTextContent('Đáp án: E');
    expect(lines[8]).toHaveTextContent('Đáp án E không có trong các lựa chọn.');
    expect(lines[8]).toHaveClass('bg-danger-soft');
    expect(lines[0]).not.toHaveClass('bg-danger-soft');

    const second = screen.getByRole('listitem', { name: 'Câu 2' });
    expect(second).toHaveTextContent('Câu 2 · dòng 6 · Một đáp án · 1 điểm · Có lỗi');
    expect(screen.getByRole('listitem', { name: 'Câu 1' })).toHaveTextContent(
      'Trùng với một câu đã có trong ngân hàng',
    );
    expect(screen.getByRole('button', { name: 'Tạo đề' })).toBeDisabled();
    expect(screen.getByText('Sửa hết các câu lỗi thì nút Tạo đề mới bật.')).toBeInTheDocument();
  });

  it('saves a fixed card, then creates the exam and offers to schedule it', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/drafts/d1': WITH_ERROR,
      'PATCH /api/drafts/d1': FIXED,
      'POST /api/drafts/d1/create-exam': { examId: 'e1', questionCount: 2 },
    });
    renderApp('/gv/nhap-de/d1');
    const user = userEvent.setup();

    const second = await screen.findByRole('listitem', { name: 'Câu 2' });
    await user.click(within(second).getByRole('button', { name: 'Sửa' }));
    const form = within(second).getByRole('form', { name: 'Sửa câu hỏi' });
    await user.click(within(form).getAllByRole('radio')[0]!);
    await user.click(within(form).getByRole('button', { name: 'Xong' }));

    expect(await screen.findByText('2 câu hợp lệ · 0 câu lỗi · 1 câu trùng')).toBeInTheDocument();
    const sent = api.callsTo('PATCH /api/drafts/d1')[0]?.body as { questions: unknown[] };
    expect(sent.questions[1]).toMatchObject({ line: 6, draft: { stem: 'Y?', correct: 'a' } });

    await user.type(screen.getByLabelText('Tên đề'), 'Kiểm tra chương 1');
    await user.click(screen.getByRole('button', { name: 'Tạo đề' }));
    expect(await screen.findByText(/Đã tạo đề với 2 câu/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lên lịch ca thi' })).toHaveAttribute(
      'href',
      '/gv/ca-thi/moi?examId=e1',
    );
    expect(api.callsTo('POST /api/drafts/d1/create-exam')[0]?.body).toEqual({
      title: 'Kiểm tra chương 1',
    });
    expect(screen.queryByRole('button', { name: 'Sửa' })).not.toBeInTheDocument();
  });

  it('deletes a card by saving the list without it', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/drafts/d1': WITH_ERROR,
      'PATCH /api/drafts/d1': { ...WITH_ERROR, questions: [WITH_ERROR.questions[0]!], errors: [] },
    });
    renderApp('/gv/nhap-de/d1');
    const user = userEvent.setup();

    const second = await screen.findByRole('listitem', { name: 'Câu 2' });
    await user.click(within(second).getByRole('button', { name: 'Xóa' }));
    expect(await screen.findByText(/1 câu hợp lệ · 0 câu lỗi/)).toBeInTheDocument();
    const sent = api.callsTo('PATCH /api/drafts/d1')[0]?.body as { questions: unknown[] };
    expect(sent.questions).toHaveLength(1);
  });

  it('says when the draft cannot be loaded', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/drafts/d1': () =>
        Response.json(
          { error: { code: 'NOT_FOUND', message: 'Không tìm thấy bản nháp này.' } },
          { status: 404 },
        ),
    });
    renderApp('/gv/nhap-de/d1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy bản nháp này.');
  });

  it('asks the AI to clean up the text, and shows the draft read again (US-48)', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/drafts/d1': WITH_ERROR,
      'GET /api/ai/usage': { used: 3, limit: 50, provider: 'mock' },
      'POST /api/ai/normalize': { draft: FIXED, usage: { used: 4, limit: 50, provider: 'mock' } },
    });
    renderApp('/gv/nhap-de/d1');
    const user = userEvent.setup();

    const section = await screen.findByRole('region', { name: 'Nhờ AI chuẩn hóa' });
    expect(await within(section).findByText(/đã dùng 3\/50 hôm nay/)).toBeInTheDocument();
    expect(within(section).getByText(/Chế độ thử/)).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Nhờ AI chuẩn hóa' }));

    expect(await screen.findByText('2 câu hợp lệ · 0 câu lỗi · 1 câu trùng')).toBeInTheDocument();
    expect(api.callsTo('POST /api/ai/normalize')[0]?.body).toEqual({ draftId: 'd1' });
    // No error left: the offer goes away with them.
    expect(screen.queryByRole('region', { name: 'Nhờ AI chuẩn hóa' })).not.toBeInTheDocument();
  });

  it('does not offer the clean-up for a draft of the AI or of a spreadsheet', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/drafts/d1': { ...WITH_ERROR, source: 'excel' },
    });
    renderApp('/gv/nhap-de/d1');
    expect(await screen.findByText(/1 câu lỗi/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nhờ AI chuẩn hóa' })).not.toBeInTheDocument();
  });
});
