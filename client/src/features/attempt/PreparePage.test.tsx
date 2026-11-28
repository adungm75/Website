import type { PrepareView } from '@app/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const LEARNER = makeMe();
const view = (extra: Partial<PrepareView> = {}): PrepareView => ({
  session: {
    id: 'ca1',
    title: 'Giữa kì',
    classroomName: 'Nhóm 01',
    subjectName: 'Công nghệ phần mềm',
    openAt: '2026-12-01T01:00:00.000Z',
    closeAt: '2026-12-01T02:00:00.000Z',
    durationMinutes: 45,
    lateFullTime: true,
    maxAttempts: 1,
    questionCount: 40,
    devices: 'ca_hai',
    proctoring: { enabled: true, camera: 'bat_buoc_may_tinh', fullscreen: true },
  },
  state: 'dang_mo',
  serverTime: '2026-12-01T01:10:00.000Z',
  device: 'may_tinh',
  attemptsUsed: 0,
  activeAttemptId: null,
  blocked: null,
  ...extra,
});

describe('preparing to start (H3, US-26)', () => {
  it('counts down by the server clock and turns the button on at the open time (criterion 1)', async () => {
    // The device's clock is an hour off: only the server's time counts.
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-01T02:00:00.000Z') });
    let opened = false;
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': () =>
        opened
          ? view()
          : view({ state: 'da_giao', blocked: 'chua_mo', serverTime: '2026-12-01T00:59:57.000Z' }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');

    expect(await screen.findByText('00:03')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
    opened = true;
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled());
  });

  it('starts the attempt and opens it (criterion 2)', async () => {
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view(),
      'POST /api/sessions/ca1/start': Response.json(
        { attemptId: 'bai1', resumed: false },
        { status: 201 },
      ),
    });
    const { router } = renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();

    expect(await screen.findByText('40 câu')).toBeInTheDocument();
    expect(
      screen.getByText('Bắt buộc bật camera khi làm trên máy tính, toàn màn hình trên máy tính'),
    ).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: 'Vào thi' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/lam-bai/bai1'));
    expect(api.callsTo('POST /api/sessions/ca1/start')).toHaveLength(1);
  });

  it('goes back to an attempt in progress (criterion 3)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({ activeAttemptId: 'bai1', attemptsUsed: 1 }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByRole('link', { name: 'Làm tiếp' })).toHaveAttribute(
      'href',
      '/lam-bai/bai1',
    );
    expect(screen.queryByRole('button', { name: 'Vào thi' })).toBeNull();
  });

  it('explains why a phone cannot start a computer-only session (criterion 4)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({
        device: 'dien_thoai',
        blocked: 'sai_thiet_bi',
        session: { ...view().session, devices: 'chi_may_tinh' },
      }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText(/chỉ làm được trên máy tính/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
  });

  it('shows the refusal of the server and the new state (criterion 5)', async () => {
    let used = 0;
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': () =>
        used ? view({ attemptsUsed: 1, blocked: 'het_luot' }) : view(),
      'POST /api/sessions/ca1/start': () => {
        used = 1;
        return apiError(409, 'START_BLOCKED', 'Bạn đã dùng hết số lần làm của ca thi này.', {
          reason: 'het_luot',
        });
      },
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Vào thi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('hết số lần làm');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled());
  });

  it('says when the learner is not in the class', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': apiError(
        403,
        'FORBIDDEN',
        'Bạn không thuộc lớp của ca thi này.',
      ),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText('Bạn không thuộc lớp của ca thi này.')).toBeInTheDocument();
  });
});
