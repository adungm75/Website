import {
  DEFAULT_SESSION_CONFIG,
  type ClassSummary,
  type ExamSummary,
  type SessionView,
  type Subject,
  type Term,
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
const TERM: Term = {
  id: 't1',
  academicYearId: 'y1',
  academicYearName: '2026–2027',
  name: 'Học kì 1',
  startDate: '2026-08-01',
  endDate: '2027-01-17',
  status: 'dang_hoc',
};
const SUBJECT: Subject = { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' };
const classOf = (id: string, name: string): ClassSummary => ({
  id,
  termId: 't1',
  name,
  subject: SUBJECT,
  teacher: { id: 'gv', name: 'Đào Minh Tuấn' },
  joinCode: 'K7M2Q9XA',
  memberCount: 12,
  createdAt: '2026-11-16T03:00:00.000Z',
});
const EXAM: ExamSummary = {
  id: 'e1',
  subject: SUBJECT,
  title: 'Giữa kì',
  status: 'san_sang',
  questionCount: 40,
  totalPoints: 10,
  createdBy: { id: 'gv', name: 'Đào Minh Tuấn' },
  createdAt: '2026-11-16T03:00:00.000Z',
  locked: false,
};
const SESSION: SessionView = {
  id: 'ca1',
  title: 'Giữa kì',
  exam: { id: 'e1', title: 'Giữa kì' },
  classroom: { id: 'c1', name: 'Nhóm 01', termId: 't1' },
  assignAt: null,
  openAt: '2026-12-01T01:00:00.000Z',
  closeAt: '2026-12-01T02:00:00.000Z',
  durationMinutes: 45,
  lateFullTime: true,
  maxAttempts: 1,
  config: DEFAULT_SESSION_CONFIG,
  cancelledAt: null,
  state: 'da_giao',
  endsAt: '2026-12-01T02:45:00.000Z',
  createdAt: '2026-11-28T03:00:00.000Z',
};

describe('session list (US-22)', () => {
  it('lists the sessions of the term in Vietnam time, and cancels one after confirming', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions': [SESSION, { ...SESSION, id: 'ca2', state: 'da_ket_thuc' }],
      'POST /api/sessions/ca1/cancel': { ...SESSION, state: 'da_huy' },
    });
    renderApp('/gv/ca-thi');
    const click = userEvent.setup();

    expect(
      (await screen.findAllByText(/Nhóm 01 · Mở 08:00 · 01\/12\/2026 · Đóng 09:00 · 01\/12\/2026/))
        .length,
    ).toBe(2);
    expect(api.callsTo('GET /api/sessions')[0]?.path).toBe('/api/sessions?termId=t1');
    // An ended session has nothing left to change.
    expect(screen.getAllByRole('button', { name: /Hủy ca Giữa kì/ })).toHaveLength(1);

    await click.click(screen.getByRole('button', { name: 'Hủy ca Giữa kì, Nhóm 01' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/không còn thấy nút Vào thi/)).toBeInTheDocument();
    await click.click(within(dialog).getByRole('button', { name: 'Hủy ca thi' }));
    await waitFor(() => expect(api.callsTo('POST /api/sessions/ca1/cancel')).toHaveLength(1));
  });

  it('says when the term has no session yet', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [TERM], 'GET /api/sessions': [] });
    renderApp('/gv/ca-thi');
    expect(await screen.findByText('Chưa có ca thi nào trong kì này')).toBeInTheDocument();
  });
});

describe('scheduling form starts from the school defaults (US-51)', () => {
  it("takes the administrator's proctoring defaults", async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/exams': [EXAM],
      'GET /api/classes': [classOf('c1', 'Nhóm 01')],
      'GET /api/session-defaults': {
        ...DEFAULT_SESSION_CONFIG,
        proctoring: { enabled: true, camera: 'tat', countedTypes: ['05'], fullscreen: false },
      },
    });
    renderApp('/gv/ca-thi/moi');
    const form = await screen.findByRole('form', { name: 'Lên lịch ca thi' });
    expect(within(form).getByLabelText('Camera')).toHaveValue('tat');
    expect(within(form).getByLabelText('04 · Chuyển sang tab khác')).not.toBeChecked();
    expect(
      within(form).getByLabelText('Yêu cầu toàn màn hình trên mọi thiết bị'),
    ).not.toBeChecked();
  });
});

describe('scheduling form (G7, US-22)', () => {
  it('shows 11 before detection is enabled and saves both choices when counting phones', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1': SESSION,
      'PATCH /api/sessions/ca1': SESSION,
      'GET /api/sessions': [SESSION],
    });
    renderApp('/gv/ca-thi/ca1/sua');
    const click = userEvent.setup();
    const count = await screen.findByLabelText(/11 · .*điện thoại/);
    const detect = screen.getByLabelText(/điện thoại.*thử nghiệm/);
    expect(count).not.toBeChecked();
    expect(detect).not.toBeChecked();
    await click.selectOptions(screen.getByLabelText('Camera'), 'tat');
    expect(count).toBeDisabled();
    await click.selectOptions(screen.getByLabelText('Camera'), 'tuy_chon');
    await click.click(detect);
    expect(count).not.toBeChecked();
    await click.click(count);
    await click.click(detect);
    expect(count).not.toBeChecked();
    await click.click(count);
    expect(detect).toBeChecked();
    await click.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(api.callsTo('PATCH /api/sessions/ca1')[0]?.body).toMatchObject({
        config: {
          proctoring: { phoneDetection: true, countedTypes: expect.arrayContaining(['11']) },
        },
      }),
    );
  });

  it('starts from the defaults, previews the times and makes one session per class', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/exams': [EXAM, { ...EXAM, id: 'e2', title: 'Nháp', status: 'nhap' }],
      'GET /api/classes': [classOf('c1', 'Nhóm 01'), classOf('c2', 'Nhóm 02')],
      'POST /api/sessions': Response.json([SESSION, { ...SESSION, id: 'ca2' }], { status: 201 }),
      'GET /api/sessions': [],
    });
    const { router } = renderApp('/gv/ca-thi/moi?examId=e1');
    const click = userEvent.setup();

    const form = await screen.findByRole('form', { name: 'Lên lịch ca thi' });
    // Only ready exams can be given.
    expect(within(form).queryByRole('option', { name: /Nháp/ })).toBeNull();
    // Defaults of criterion 2.
    expect(within(form).getByLabelText('Khi vào thi muộn')).toHaveValue('du');
    expect(within(form).getByLabelText('Số lần làm')).toHaveValue(1);
    expect(within(form).getByLabelText('Xáo trộn thứ tự câu')).toBeChecked();
    expect(within(form).getByLabelText('Xáo trộn đáp án')).toBeChecked();
    expect(within(form).getByLabelText('Sau khi nộp, người học được')).toHaveValue('chi_diem');
    expect(within(form).getByLabelText('Sau K')).toHaveValue(1);
    expect(within(form).getByLabelText('Đơn vị')).toHaveValue('ngay');
    expect(within(form).getByLabelText('Thiết bị được dùng')).toHaveValue('ca_hai');
    expect(within(form).getByLabelText('Bật giám sát')).toBeChecked();
    expect(within(form).getByLabelText('04 · Chuyển sang tab khác')).toBeChecked();
    expect(within(form).queryByLabelText(/06 ·/)).toBeNull();

    await click.click(within(form).getByLabelText('Nhóm 01 (12)'));
    await click.click(within(form).getByLabelText('Nhóm 02 (12)'));
    await click.type(within(form).getByLabelText('Giờ mở'), '2026-12-01T08:00');
    await click.type(within(form).getByLabelText(/Giờ đóng/), '2026-12-01T09:00');

    const timeline = screen.getByRole('region', { name: 'Dải thời gian' });
    expect(within(timeline).getByText('Ngay khi lưu')).toBeInTheDocument();
    expect(within(timeline).getByText('09:45 · 01/12/2026')).toBeInTheDocument();

    await click.click(within(form).getByRole('button', { name: 'Tạo 2 ca thi' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/gv/ca-thi'));
    expect(api.callsTo('POST /api/sessions')[0]?.body).toMatchObject({
      examId: 'e1',
      classroomIds: ['c1', 'c2'],
      assignAt: null,
      openAt: '2026-12-01T01:00:00.000Z',
      closeAt: '2026-12-01T02:00:00.000Z',
      durationMinutes: 45,
      lateFullTime: true,
      maxAttempts: 1,
      config: DEFAULT_SESSION_CONFIG,
    });
  });

  it('shows a broken time rule as soon as it is typed (criterion 3)', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/exams': [EXAM],
      'GET /api/classes': [classOf('c1', 'Nhóm 01')],
    });
    renderApp('/gv/ca-thi/moi?examId=e1');
    const click = userEvent.setup();

    const form = await screen.findByRole('form', { name: 'Lên lịch ca thi' });
    await click.type(within(form).getByLabelText('Giờ mở'), '2026-12-01T08:00');
    await click.type(within(form).getByLabelText(/Giờ đóng/), '2026-12-01T07:00');
    // Shown while typing, before any button is pressed.
    expect(within(form).getByText('Giờ đóng phải sau giờ mở.')).toBeInTheDocument();
    // A field not touched yet says nothing until the form is sent.
    expect(within(form).queryByText('Chọn ít nhất một lớp.')).toBeNull();
    await click.clear(within(form).getByLabelText(/Giờ đóng/));
    await click.type(within(form).getByLabelText(/Giờ đóng/), '2026-12-01T10:00');
    expect(within(form).queryByText('Giờ đóng phải sau giờ mở.')).toBeNull();

    await click.click(within(form).getByRole('button', { name: 'Tạo ca thi' }));
    expect(await within(form).findByText('Chọn ít nhất một lớp.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/sessions')).toHaveLength(0);
  });

  it('shows the saved schedule when the edit page is opened again', async () => {
    let saved = SESSION;
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1': () => saved,
      'PATCH /api/sessions/ca1': (call) => {
        saved = { ...SESSION, title: (call.body as { title: string }).title };
        return saved;
      },
      'GET /api/sessions': () => [saved],
    });
    const { router } = renderApp('/gv/ca-thi/ca1/sua');
    const click = userEvent.setup();

    const title = await screen.findByLabelText('Tên ca thi');
    await click.clear(title);
    await click.type(title, 'Ca chiều');
    await click.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/gv/ca-thi'));
    await router.navigate('/gv/ca-thi/ca1/sua');
    expect(await screen.findByLabelText('Tên ca thi')).toHaveValue('Ca chiều');
  });

  it('sends back a time it did not change exactly as stored', async () => {
    const withSeconds = {
      ...SESSION,
      openAt: '2026-12-01T01:00:42.123Z',
      state: 'dang_mo' as const,
    };
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1': withSeconds,
      'PATCH /api/sessions/ca1': withSeconds,
      'GET /api/sessions': [],
    });
    renderApp('/gv/ca-thi/ca1/sua');
    const click = userEvent.setup();
    const close = await screen.findByLabelText(/Giờ đóng/);
    await click.clear(close);
    await click.type(close, '2026-12-01T09:30');
    await click.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(api.callsTo('PATCH /api/sessions/ca1')[0]?.body).toMatchObject({
        openAt: '2026-12-01T01:00:42.123Z',
        closeAt: '2026-12-01T02:30:00.000Z',
      }),
    );
  });

  it('only lets the close time change once the session has opened', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1': { ...SESSION, state: 'dang_mo' },
      'PATCH /api/sessions/ca1': { ...SESSION, state: 'dang_mo' },
      'GET /api/sessions': [],
    });
    renderApp('/gv/ca-thi/ca1/sua');
    const click = userEvent.setup();

    const form = await screen.findByRole('form', { name: 'Sửa lịch ca thi' });
    expect(within(form).getByText(/chỉ được lùi giờ đóng/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Giờ mở')).toBeDisabled();
    expect(within(form).getByLabelText('Thời lượng (phút)')).toBeDisabled();
    expect(within(form).getByLabelText('Xáo trộn đáp án')).toBeDisabled();
    const close = within(form).getByLabelText(/Giờ đóng/);
    expect(close).toBeEnabled();
    expect(close).toHaveValue('2026-12-01T09:00');

    await click.clear(close);
    await click.type(close, '2026-12-01T09:30');
    await click.click(within(form).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(api.callsTo('PATCH /api/sessions/ca1')[0]?.body).toMatchObject({
        title: 'Giữa kì',
        openAt: '2026-12-01T01:00:00.000Z',
        closeAt: '2026-12-01T02:30:00.000Z',
      }),
    );
  });

  it('shows what the server refuses', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/sessions/ca1': SESSION,
      'PATCH /api/sessions/ca1': apiError(
        409,
        'SESSION_STARTED',
        'Ca thi đã mở: chỉ được lùi giờ đóng. Muốn đổi điều khác, hãy hủy ca và lên lịch ca mới.',
      ),
    });
    renderApp('/gv/ca-thi/ca1/sua');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('chỉ được lùi giờ đóng');
  });
});
