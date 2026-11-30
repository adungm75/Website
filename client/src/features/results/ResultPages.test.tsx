import type { AttemptResult } from '@app/shared';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));
const BASE: AttemptResult = {
  attemptId: 'bai1',
  sessionId: 'ca1',
  title: 'Giữa kì',
  classroomName: 'Nhóm 01',
  status: 'da_nop',
  submittedAt: '2026-12-01T01:20:00.000Z',
  review: 'chi_diem',
  level: 'chi_diem',
  moreAt: null,
  score: 4.75,
  maxScore: 6.5,
  scale10: 7.31,
  questions: null,
};
const WORK: AttemptResult['questions'] = [
  {
    id: 'q1',
    type: 'mot_dap_an',
    content: { stem: 'Câu một?', options: opts('a', 'b') },
    points: 1,
    score: 1,
    response: { choice: 'b' },
    answerKey: null,
  },
  {
    id: 'q2',
    type: 'mot_dap_an',
    content: { stem: 'Câu hai?', options: opts('a', 'b') },
    points: 1,
    score: 0,
    response: null,
    answerKey: null,
  },
];

function open(result: AttemptResult, violations: unknown[] = []) {
  mockApi({
    'GET /api/me': makeMe(),
    'GET /api/attempts/bai1/result': result,
    'GET /api/attempts/bai1/violations': { violations },
    'GET /api/evidence/vp1': {
      url: '/api/evidence/vp1/image?exp=1&sig=s',
      expiresAt: '2026-12-01T03:10:00.000Z',
    },
  });
  renderApp('/ket-qua/bai1');
}

describe('result and review (H5, US-30)', () => {
  it('khong: says the session shows nothing', async () => {
    open({ ...BASE, review: 'khong', level: 'khong', score: null, maxScore: null, scale10: null });
    expect(await screen.findByText('Ca thi này không cho xem lại kết quả.')).toBeInTheDocument();
    expect(screen.queryByText('Điểm')).toBeNull();
  });

  it('chi_diem: the score on its own scale and out of 10, and when more opens (criteria 1 and 3)', async () => {
    open({ ...BASE, moreAt: '2026-12-02T02:45:00.000Z' });
    expect(await screen.findByText('Thang 10')).toBeInTheDocument();
    expect(screen.getByText('7,31')).toBeInTheDocument();
    expect(screen.getByText(/4,75/)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Bạn xem được điểm của bài. Bài làm và đáp án đúng sẽ mở lúc 09:45 · 02/12/2026.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Câu 1')).toBeNull();
  });

  it('bai_lam: the learner’s answers as given, unchangeable, without the right answers', async () => {
    open({ ...BASE, review: 'bai_lam', level: 'bai_lam', questions: WORK });
    const first = within((await screen.findByText('Câu 1')).closest('li')!);
    expect(first.getByRole('radio', { name: /Lựa chọn b/ })).toBeChecked();
    expect(first.getByRole('radio', { name: /Lựa chọn b/ })).toBeDisabled();
    expect(first.getByText('1 / 1 điểm')).toBeInTheDocument();
    expect(screen.getByText('Bạn chưa làm câu này.')).toBeInTheDocument();
    expect(screen.queryByText('Đáp án đúng')).toBeNull();
  });

  it('bai_lam before the end: no score of any question, and says when they appear', async () => {
    open({
      ...BASE,
      review: 'bai_lam',
      level: 'bai_lam',
      questions: WORK!.map((question) => ({ ...question, score: null })),
    });
    const first = within((await screen.findByText('Câu 1')).closest('li')!);
    expect(first.getByText('1 điểm')).toBeInTheDocument();
    expect(first.queryByText(/\/ 1 điểm/)).toBeNull();
    expect(screen.getByText(/Điểm từng câu hiện khi cả ca thi kết thúc/)).toBeInTheDocument();
  });

  it('bai_lam_va_dap_an: the right answer under each question (criterion 2)', async () => {
    open({
      ...BASE,
      review: 'bai_lam_va_dap_an',
      level: 'bai_lam_va_dap_an',
      questions: WORK!.map((question) => ({ ...question, answerKey: { correct: 'b' } })),
    });
    const second = within((await screen.findByText('Câu 2')).closest('li')!);
    expect(second.getByText('Đáp án đúng')).toBeInTheDocument();
    expect(second.getByText('B. Lựa chọn b')).toBeInTheDocument();
  });

  it('lists the counted violations with the learner’s own photos (US-39 criterion 2)', async () => {
    open({ ...BASE, review: 'chi_diem', level: 'chi_diem' }, [
      {
        id: 'vp1',
        type: '02',
        level: 1,
        reason: 'Có nhiều người trước camera',
        at: '2026-12-01T01:13:00.000Z',
        hasEvidence: true,
      },
      {
        id: 'vp2',
        type: '04',
        level: 2,
        reason: 'Chuyển sang tab khác',
        at: '2026-12-01T01:20:00.000Z',
        hasEvidence: false,
      },
    ]);
    const section = await screen.findByRole('region', { name: 'Vi phạm được tính' });
    expect(section).toHaveTextContent('Có nhiều người trước camera');
    expect(section).toHaveTextContent('Chuyển sang tab khác');
    expect(await screen.findAllByRole('img', { name: 'Ảnh bằng chứng của vi phạm' })).toHaveLength(
      1,
    );
  });

  it('shows no violation section when there is none', async () => {
    open({ ...BASE, review: 'chi_diem', level: 'chi_diem' });
    await screen.findByText('Bạn xem được điểm của bài.');
    expect(screen.queryByRole('region', { name: 'Vi phạm được tính' })).toBeNull();
  });

  it('says plainly when the result is someone else’s (criterion 4)', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1/result': apiError(
        403,
        'FORBIDDEN',
        'Đây không phải bài làm của bạn.',
      ),
    });
    renderApp('/ket-qua/bai1');
    expect(await screen.findByText('Đây không phải bài làm của bạn.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });

  it('lists the submitted attempts, with the score only where it may be seen', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/me/results': [
        {
          attemptId: 'bai1',
          title: 'Giữa kì',
          classroomName: 'Nhóm 01',
          submittedAt: BASE.submittedAt,
          score: 4.75,
          maxScore: 6.5,
        },
        {
          attemptId: 'bai2',
          title: 'Cuối kì',
          classroomName: 'Nhóm 01',
          submittedAt: BASE.submittedAt,
          score: null,
          maxScore: null,
        },
      ],
    });
    renderApp('/ket-qua');
    expect(await screen.findByRole('link', { name: /Giữa kì.*4,75 \/ 6,5/ })).toHaveAttribute(
      'href',
      '/ket-qua/bai1',
    );
    expect(screen.getByRole('link', { name: /Cuối kì.*Chưa xem được điểm/ })).toBeInTheDocument();
  });
});
