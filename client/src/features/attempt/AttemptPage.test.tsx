import type { AttemptView } from '@app/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.classList.remove('dark');
});

const LEARNER = makeMe();
const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));

const ATTEMPT: AttemptView = {
  id: 'bai1',
  sessionId: 'ca1',
  title: 'Kiểm tra giữa kì · Công nghệ phần mềm',
  classroomName: 'Nhóm 01',
  attemptNo: 1,
  maxAttempts: 1,
  status: 'dang_lam',
  device: 'may_tinh',
  startedAt: '2026-12-01T01:00:00.000Z',
  deadlineAt: '2026-12-01T01:45:00.000Z',
  submittedAt: null,
  serverTime: '2026-12-01T01:12:45.000Z',
  violationCount: 1,
  proctoring: { enabled: false, fullscreen: false, camera: 'tat' as const },
  questions: [
    {
      id: 'q1',
      type: 'mot_dap_an',
      content: { stem: 'Câu một?', options: opts('a', 'b', 'c', 'd') },
      points: 0.25,
    },
    {
      id: 'q2',
      type: 'nhieu_dap_an',
      content: { stem: 'Câu hai?', options: opts('a', 'b', 'c') },
      points: 1,
    },
    {
      id: 'q3',
      type: 'keo_tha',
      content: {
        mode: 'dien_cho_trong',
        stem: 'Điền [[1]] và [[2]].',
        items: opts('i1', 'i2', 'i3'),
      },
      points: 1,
    },
    {
      id: 'q4',
      type: 'keo_tha',
      content: { mode: 'sap_xep', stem: 'Xếp các bước.', items: opts('s1', 's2', 's3') },
      points: 1,
    },
    {
      id: 'q5',
      type: 'noi_cap',
      content: { stem: 'Nối.', left: opts('l1', 'l2'), right: opts('r1', 'r2') },
      points: 1,
    },
  ],
  answers: [
    {
      questionId: 'q2',
      response: { choices: ['a'] },
      savedAt: '2026-12-01T01:05:00.000Z',
      flagged: true,
    },
  ],
};

function open(attempt: AttemptView = ATTEMPT) {
  mockApi({ 'GET /api/me': LEARNER, 'GET /api/attempts/bai1': attempt });
  renderApp('/lam-bai/bai1');
}

const cell = (n: number) => screen.getByRole('button', { name: new RegExp(`^Câu ${n}, `) });

describe('taking the exam on a computer (H4, US-27)', () => {
  it('shows one question per page, the timer by the server clock and the warning chip (criterion 1)', async () => {
    // The device clock is far off; only the gap to the server's time matters.
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2030-01-01T00:00:00.000Z') });
    open();
    expect(
      await screen.findByRole('heading', { level: 1, name: ATTEMPT.title }),
    ).toBeInTheDocument();
    expect(screen.getByText('Nhóm 01 · 5 câu · Lần 1/1')).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('32:15');
    expect(screen.getByText('Cảnh báo 1/3')).toBeInTheDocument();
    expect(screen.getByText('Câu 1 / 5')).toBeInTheDocument();
    expect(screen.getByText('Một đáp án · 0,25 điểm')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('timer')).toHaveTextContent('32:10');
  });

  it('has a 5-column palette with the four states, keys to move and pick, and Submit on top (criterion 2)', async () => {
    open();
    const click = userEvent.setup();
    await screen.findByText('Câu 1 / 5');
    expect(screen.getByRole('button', { name: 'Nộp bài' })).toBeInTheDocument();
    const palette = screen.getByRole('region', { name: 'Bảng câu hỏi' });
    expect(within(palette).getAllByRole('list')[0]).toHaveClass('grid-cols-5');
    expect(cell(1)).toHaveAttribute('data-state', 'dang_xem');
    expect(cell(2)).toHaveAttribute('data-state', 'danh_dau');
    expect(cell(3)).toHaveAttribute('data-state', 'chua_lam');

    await click.keyboard('b');
    expect(screen.getByRole('radio', { name: /Lựa chọn b/ })).toBeChecked();
    await click.keyboard('{ArrowRight}');
    expect(screen.getByText('Câu 2 / 5')).toBeInTheDocument();
    expect(cell(1)).toHaveAttribute('data-state', 'da_lam');
    await click.keyboard('3');
    expect(screen.getByRole('checkbox', { name: /Lựa chọn c/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Lựa chọn a/ })).toBeChecked();
    await click.keyboard('{ArrowLeft}');
    expect(screen.getByText('Câu 1 / 5')).toBeInTheDocument();

    await click.click(cell(5));
    expect(screen.getByText('Câu 5 / 5')).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: 'Đánh dấu xem lại' }));
    await click.click(cell(1));
    expect(cell(5)).toHaveAttribute('data-state', 'danh_dau');
  });

  it('keeps the time left when the device clock is changed in the middle of the exam (criterion 5)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-01T01:12:45.000Z') });
    open();
    expect(await screen.findByRole('timer')).toHaveTextContent('32:15');
    // The learner puts the clock an hour back: nothing changes on the page.
    vi.setSystemTime(new Date('2026-12-01T00:12:45.000Z'));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole('timer')).toHaveTextContent('32:13');
  });

  it('moves to the next question with → even from a focused option, without changing it', async () => {
    open();
    const click = userEvent.setup();
    await screen.findByText('Câu 1 / 5');
    await click.click(screen.getByRole('radio', { name: /Lựa chọn b/ }));
    expect(screen.getByRole('radio', { name: /Lựa chọn b/ })).toHaveFocus();
    await click.keyboard('{ArrowRight}');
    expect(screen.getByText('Câu 2 / 5')).toBeInTheDocument();
    await click.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: /Lựa chọn b/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Lựa chọn c/ })).not.toBeChecked();
  });

  it('leaves keys alone in a list and with Ctrl, and a second press unpicks a choice', async () => {
    open();
    const click = userEvent.setup();
    await screen.findByText('Câu 1 / 5');
    await click.keyboard('{Control>}{ArrowRight}{/Control}');
    expect(screen.getByText('Câu 1 / 5')).toBeInTheDocument();
    await click.click(cell(2));
    await click.keyboard('b');
    expect(screen.getByRole('checkbox', { name: /Lựa chọn b/ })).toBeChecked();
    await click.keyboard('b');
    expect(screen.getByRole('checkbox', { name: /Lựa chọn b/ })).not.toBeChecked();
    await click.click(cell(5));
    // Focus moves to the new question first; then the learner goes into the list.
    await waitFor(() => expect(screen.getByRole('region', { name: 'Câu 5' })).toHaveFocus());
    const list = screen.getByLabelText('Nối "Lựa chọn l1" với');
    list.focus();
    await click.keyboard('{ArrowLeft}');
    expect(screen.getByText('Câu 5 / 5')).toBeInTheDocument();
  });

  it('says in words when a question is flagged', async () => {
    open();
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Đánh dấu xem lại' }));
    expect(screen.getByRole('button', { name: 'Đã đánh dấu' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('switches between light and dark with one button (criterion 6)', async () => {
    open();
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Chuyển sang giao diện tối' }));
    expect(document.documentElement).toHaveClass('dark');
    await click.click(screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' }));
    expect(document.documentElement).not.toHaveClass('dark');
  });
});

describe('taking the exam on a phone (H4, US-27)', () => {
  const PHONE: AttemptView = { ...ATTEMPT, device: 'dien_thoai' };

  it('has no Submit on top; the 6-column sheet is the only place to submit (criterion 3)', async () => {
    open(PHONE);
    const click = userEvent.setup();
    expect(await screen.findByRole('timer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nộp bài' })).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Tiến độ làm bài' })).toHaveAttribute(
      'aria-valuenow',
      '1',
    );

    await click.click(screen.getByRole('button', { name: /Câu 1\/5 · Bảng câu hỏi/ }));
    const sheet = screen.getByRole('dialog', { name: 'Bảng câu hỏi' });
    expect(within(sheet).getByText('Đã làm 1/5 · đánh dấu 1 câu')).toBeInTheDocument();
    expect(within(sheet).getAllByRole('list')[0]).toHaveClass('grid-cols-6');
    expect(within(sheet).getByRole('button', { name: 'Nộp bài' })).toBeInTheDocument();
    await click.click(within(sheet).getByRole('button', { name: /^Câu 3, / }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Câu 3\/5 · Bảng câu hỏi/ })).toBeInTheDocument();
  });

  it('puts a card into a blank by tapping the card, then the blank (criterion 4)', async () => {
    open(PHONE);
    const click = userEvent.setup();
    await screen.findByRole('timer');
    await click.click(screen.getByRole('button', { name: 'Câu sau' }));
    await click.click(screen.getByRole('button', { name: 'Câu sau' }));
    await click.click(screen.getByRole('button', { name: 'Lựa chọn i2' }));
    await click.click(screen.getByRole('button', { name: /^Chỗ trống 1/ }));
    expect(screen.getByRole('button', { name: /^Chỗ trống 1: Lựa chọn i2/ })).toBeInTheDocument();
    // The card left the tray; tapping the blank gives it back.
    expect(screen.queryByRole('button', { name: 'Lựa chọn i2' })).toBeNull();
    await click.click(screen.getByRole('button', { name: /^Chỗ trống 1: Lựa chọn i2/ }));
    expect(screen.getByRole('button', { name: 'Lựa chọn i2' })).toBeInTheDocument();
  });

  it('orders with up and down, and matches with a list per item (criterion 4)', async () => {
    open(PHONE);
    const click = userEvent.setup();
    await screen.findByRole('timer');
    for (let i = 0; i < 3; i++) await click.click(screen.getByRole('button', { name: 'Câu sau' }));
    await click.click(screen.getByRole('button', { name: 'Đưa "Lựa chọn s3" lên' }));
    const items = within(screen.getByRole('region', { name: 'Câu 4' })).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Lựa chọn s1'),
      expect.stringContaining('Lựa chọn s3'),
      expect.stringContaining('Lựa chọn s2'),
    ]);

    await click.click(screen.getByRole('button', { name: 'Câu sau' }));
    await click.selectOptions(screen.getByLabelText('Nối "Lựa chọn l1" với'), 'r2');
    expect(screen.getByLabelText('Nối "Lựa chọn l1" với')).toHaveValue('r2');
  });
});

describe('a finished attempt', () => {
  it('is not shown again for answering', async () => {
    open({ ...ATTEMPT, status: 'da_nop' });
    expect(await screen.findByText('Bài làm này đã được nộp.')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).toBeNull();
  });
});
