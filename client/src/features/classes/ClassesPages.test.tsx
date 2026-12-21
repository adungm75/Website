import type { ClassDetail, ClassSummary, LearnerClass, Subject, Term } from '@app/shared';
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
const LEARNER = makeMe({ id: 'an', role: 'nguoi_hoc', name: 'Nguyễn Văn An' });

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
const CLASS: ClassSummary = {
  id: 'c1',
  termId: 't1',
  name: 'Công nghệ phần mềm, nhóm 01',
  subject: SUBJECT,
  teacher: { id: 'gv', name: 'Đào Minh Tuấn' },
  joinCode: 'K7M2Q9XA',
  memberCount: 1,
  createdAt: '2026-11-16T03:00:00.000Z',
};
const DETAIL: ClassDetail = {
  ...CLASS,
  members: [
    {
      id: 'an',
      name: 'Nguyễn Văn An',
      email: 'an@example.com',
      code: '2310001',
      homeClass: '23KTMT2',
      addedAt: '2026-11-16T03:00:00.000Z',
      pending: false,
    },
  ],
};
const MY_CLASS: LearnerClass = {
  id: 'c1',
  termId: 't1',
  termName: 'Học kì 1 · 2026–2027',
  name: CLASS.name,
  subject: SUBJECT,
  teacherName: 'Đào Minh Tuấn',
};

describe('class list of a teacher (G2, US-14)', () => {
  it('lists the classes of the selected term with their join codes', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes': [CLASS],
    });
    renderApp('/gv/lop');

    const row = (await screen.findByRole('link', { name: /Công nghệ phần mềm, nhóm 01/ })).closest(
      'li',
    )!;
    expect(within(row).getByText('K7M2Q9XA')).toBeInTheDocument();
    expect(within(row).getByText(/1 sinh viên/)).toBeInTheDocument();
    expect(api.callsTo('GET /api/classes')[0]?.path).toBe('/api/classes?termId=t1');
  });

  it('creates a class in the selected term', async () => {
    const created: ClassSummary = { ...CLASS, id: 'c2', name: 'Nhóm 02', memberCount: 0 };
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/subjects': [SUBJECT],
      'GET /api/classes': [],
      'POST /api/classes': () => {
        api.reply('GET /api/classes', [created]);
        return Response.json(created, { status: 201 });
      },
    });
    renderApp('/gv/lop');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Tạo lớp' }));
    const form = screen.getByRole('form', { name: 'Tạo lớp' });
    await click.type(within(form).getByLabelText('Tên lớp học phần'), 'Nhóm 02');
    await click.selectOptions(await within(form).findByLabelText('Môn học'), 's1');
    await click.click(within(form).getByRole('button', { name: 'Tạo lớp' }));

    await waitFor(() =>
      expect(api.callsTo('POST /api/classes')[0]?.body).toEqual({
        termId: 't1',
        subjectId: 's1',
        name: 'Nhóm 02',
      }),
    );
    expect(await screen.findByRole('link', { name: /Nhóm 02/ })).toBeInTheDocument();
  });

  it('lets an administrator assign a class to a teacher', async () => {
    const api = mockApi({
      'GET /api/me': makeMe({ role: 'quan_tri' }),
      'GET /api/terms': [TERM],
      'GET /api/classes': [],
      'GET /api/subjects': [SUBJECT],
      'GET /api/classes/teachers': [TEACHER],
      'POST /api/classes': CLASS,
    });
    renderApp('/gv/lop');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Tạo lớp' }));
    const form = within(screen.getByRole('form', { name: 'Tạo lớp' }));
    await click.type(form.getByLabelText('Tên lớp học phần'), 'Nhóm 02');
    await click.selectOptions(form.getByLabelText('Môn học'), 's1');
    await click.selectOptions(form.getByRole('combobox', { name: /Giảng viên phụ trách/ }), 'gv');
    await click.click(form.getByRole('button', { name: 'Tạo lớp' }));
    await waitFor(() =>
      expect(api.callsTo('POST /api/classes')[0]?.body).toMatchObject({ teacherId: 'gv' }),
    );
  });
  it('offers no new class in a finished term', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [{ ...TERM, status: 'da_ket_thuc' }],
      'GET /api/classes': [CLASS],
    });
    renderApp('/gv/lop');
    expect(await screen.findByRole('link', { name: /nhóm 01/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo lớp' })).toBeNull();
  });

  it('guides the teacher when the term has no class yet', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [TERM], 'GET /api/classes': [] });
    renderApp('/gv/lop');
    expect(await screen.findByText('Chưa có lớp nào trong kì này')).toBeInTheDocument();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    let fail = true;
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes': () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.') : [CLASS],
    });
    renderApp('/gv/lop');
    const click = userEvent.setup();
    const alert = await screen.findByRole('alert');
    fail = false;
    await click.click(within(alert).getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('link', { name: /nhóm 01/ })).toBeInTheDocument();
  });
});

describe('class page of a teacher (G2, US-14)', () => {
  it('shows the join code and the members', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [TERM], 'GET /api/classes/c1': DETAIL });
    renderApp('/gv/lop/c1');

    expect(await screen.findByRole('heading', { level: 1, name: CLASS.name })).toBeInTheDocument();
    expect(screen.getByText('K7M2Q9XA')).toBeInTheDocument();
    const member = screen.getByText('Nguyễn Văn An').closest('li')!;
    expect(within(member).getByText(/2310001 · 23KTMT2/)).toBeInTheDocument();
  });

  it('removes a member after a confirmation', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes/c1': DETAIL,
      'DELETE /api/classes/c1/members/an': () => {
        api.reply('GET /api/classes/c1', { ...DETAIL, memberCount: 0, members: [] });
        return new Response(null, { status: 204 });
      },
    });
    renderApp('/gv/lop/c1');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Xóa Nguyễn Văn An khỏi lớp' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Xóa khỏi lớp?' });
    await click.click(within(dialog).getByRole('button', { name: 'Xóa khỏi lớp' }));

    expect(await screen.findByText(/Chưa có sinh viên nào/)).toBeInTheDocument();
    expect(api.callsTo('DELETE /api/classes/c1/members/an')).toHaveLength(1);
  });

  it('says so when the class belongs to someone else', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes/c9': apiError(403, 'FORBIDDEN', 'Bạn không có quyền với lớp này.'),
    });
    renderApp('/gv/lop/c9');
    expect(await screen.findByText('Bạn không có quyền với lớp này.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });
});

describe('my classes (H2, US-14)', () => {
  it('joins a class with its code', async () => {
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/me/classes': [],
      'POST /api/classes/join': () => {
        api.reply('GET /api/me/classes', [MY_CLASS]);
        return MY_CLASS;
      },
    });
    renderApp('/lop');
    const click = userEvent.setup();

    expect(await screen.findByText('Bạn chưa vào lớp nào')).toBeInTheDocument();
    await click.type(screen.getByLabelText('Mã tham gia'), 'k7m2 q9xa');
    await click.click(screen.getByRole('button', { name: 'Vào lớp' }));

    await waitFor(() =>
      expect(api.callsTo('POST /api/classes/join')[0]?.body).toEqual({ code: 'k7m2 q9xa' }),
    );
    expect(await screen.findByText(`Đã vào lớp ${CLASS.name}.`)).toBeInTheDocument();
    const row = screen.getByText(CLASS.name, { selector: 'p' }).closest('li')!;
    expect(within(row).getByText(/Đào Minh Tuấn · Học kì 1 · 2026–2027/)).toBeInTheDocument();
    expect(screen.getByLabelText('Mã tham gia')).toHaveValue('');
  });

  it('shows why a code was refused next to the field', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/me/classes': [],
      'POST /api/classes/join': apiError(
        404,
        'NOT_FOUND',
        'Mã tham gia không đúng. Hãy kiểm tra lại với người dạy.',
      ),
    });
    renderApp('/lop');
    const click = userEvent.setup();

    await click.type(await screen.findByLabelText('Mã tham gia'), 'SAIMA123');
    await click.click(screen.getByRole('button', { name: 'Vào lớp' }));
    expect(await screen.findByLabelText('Mã tham gia')).toHaveAccessibleDescription(
      /Mã tham gia không đúng/,
    );
  });
});

describe('adding learners on the class page (G2, US-15)', () => {
  it('uploads a class list and lists the rows that were not imported', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes/c1': DETAIL,
      'GET /api/home-classes': ['23KTMT2'],
      'POST /api/classes/c1/members/import': {
        added: 2,
        created: 1,
        alreadyMembers: 0,
        errors: [{ row: 3, message: 'Thiếu họ tên.' }],
      },
    });
    renderApp('/gv/lop/c1');
    const click = userEvent.setup();

    const file = new File(['xlsx'], 'danh-sach.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await click.upload(await screen.findByLabelText('File danh sách (.xlsx)'), file);
    await click.click(screen.getByRole('button', { name: 'Tải lên' }));

    expect(
      await screen.findByText('Đã thêm 3 sinh viên, trong đó 1 tài khoản chờ kích hoạt.'),
    ).toBeInTheDocument();
    const skipped = screen.getByRole('list', { name: 'Các hàng chưa nhập' });
    expect(within(skipped).getByText('Hàng 3: Thiếu họ tên.')).toBeInTheDocument();
    const call = api.callsTo('POST /api/classes/c1/members/import')[0];
    expect(call).toBeDefined();
  });

  it('adds a whole home class', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/classes/c1': DETAIL,
      'GET /api/home-classes': ['23KTMT2'],
      'POST /api/classes/c1/members/home-class': { added: 11, alreadyMembers: 1 },
    });
    renderApp('/gv/lop/c1');
    const click = userEvent.setup();

    await click.type(await screen.findByLabelText('Lớp sinh hoạt'), '23KTMT2');
    await click.click(screen.getByRole('button', { name: 'Thêm cả lớp' }));

    await waitFor(() =>
      expect(api.callsTo('POST /api/classes/c1/members/home-class')[0]?.body).toEqual({
        homeClass: '23KTMT2',
      }),
    );
    expect(
      await screen.findByText('Đã thêm 11 sinh viên; 1 người đã có trong lớp.'),
    ).toBeInTheDocument();
  });

  it('marks members whose account waits for activation', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/home-classes': [],
      'GET /api/classes/c1': {
        ...DETAIL,
        members: [{ ...DETAIL.members[0]!, pending: true }],
      },
    });
    renderApp('/gv/lop/c1');
    const member = (await screen.findByText('Nguyễn Văn An')).closest('li')!;
    expect(within(member).getByText('Chờ kích hoạt')).toBeInTheDocument();
  });
});
