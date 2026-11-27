import { DATE_RANGE_MESSAGE, type AcademicYear, type Subject, type Term } from '@app/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, DEFAULT_CONFIG, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ADMIN = makeMe({ id: 'admin', role: 'quan_tri', name: 'Quản trị viên' });
const SCHOOL = { schoolType: 'dai_hoc', schoolName: DEFAULT_CONFIG.schoolName };
const YEAR: AcademicYear = {
  id: 'y1',
  name: '2026–2027',
  startDate: '2026-08-01',
  endDate: '2027-07-31',
};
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

function mockAcademic(overrides: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/me': ADMIN,
    'GET /api/admin/school': SCHOOL,
    'GET /api/admin/years': [YEAR],
    'GET /api/admin/terms': [TERM],
    'GET /api/admin/subjects': [SUBJECT],
    ...(overrides as Record<string, object>),
  });
}

const section = async (name: string) => screen.findByRole('region', { name });

describe('academic settings page (Q2, US-12)', () => {
  it('shows the school, its years, terms and subjects', async () => {
    mockAcademic();
    renderApp('/qt/hoc-vu');

    const school = await section('Trường');
    expect(await within(school).findByLabelText('Tên trường')).toHaveValue(
      DEFAULT_CONFIG.schoolName,
    );
    expect(within(school).getByLabelText('Đại học')).toBeChecked();

    expect(
      await within(await section('Năm học')).findByText('01/08/2026 – 31/07/2027'),
    ).toBeInTheDocument();
    const terms = await section('Kì học');
    expect(within(terms).getByText('Học kì 1 · 2026–2027')).toBeInTheDocument();
    expect(within(terms).getByText('Đang học')).toBeInTheDocument();
    expect(
      await within(await section('Môn học')).findByText('Công nghệ phần mềm'),
    ).toBeInTheDocument();
  });

  it('switches the kind of school and the wording follows', async () => {
    const api = mockAcademic({
      'PATCH /api/admin/school': () => {
        api.reply('GET /api/config', { ...DEFAULT_CONFIG, schoolType: 'pho_thong' });
        return { schoolType: 'pho_thong', schoolName: 'Trường THPT Phan Châu Trinh' };
      },
    });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const school = await section('Trường');
    expect(
      await within(school).findByText(/Sinh viên, Giảng viên, Lớp học phần/),
    ).toBeInTheDocument();

    await click.click(within(school).getByLabelText('Phổ thông'));
    const name = within(school).getByLabelText('Tên trường');
    await click.clear(name);
    await click.type(name, 'Trường THPT Phan Châu Trinh');
    await click.click(within(school).getByRole('button', { name: 'Lưu' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/school')[0]?.body).toEqual({
        schoolType: 'pho_thong',
        schoolName: 'Trường THPT Phan Châu Trinh',
      }),
    );
    expect(await within(school).findByText(/Học sinh, Giáo viên, Lớp môn học/)).toBeInTheDocument();
  });

  it('adds a term to a year', async () => {
    const created: Term = {
      ...TERM,
      id: 't2',
      name: 'Học kì 2',
      startDate: '2027-01-18',
      endDate: '2027-06-30',
    };
    const api = mockAcademic({
      'POST /api/admin/terms': () => {
        api.reply('GET /api/admin/terms', [created, TERM]);
        return Response.json(created, { status: 201 });
      },
    });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const terms = await section('Kì học');

    await click.click(await within(terms).findByRole('button', { name: 'Thêm kì học' }));
    const form = within(terms).getByRole('form', { name: 'Thêm kì học' });
    await click.selectOptions(within(form).getByLabelText('Năm học'), 'y1');
    await click.type(within(form).getByLabelText('Tên kì học'), 'Học kì 2');
    await click.type(within(form).getByLabelText('Ngày bắt đầu'), '2027-01-18');
    await click.type(within(form).getByLabelText('Ngày kết thúc'), '2027-06-30');
    await click.click(within(form).getByRole('button', { name: 'Lưu' }));

    await waitFor(() =>
      expect(api.callsTo('POST /api/admin/terms')[0]?.body).toEqual({
        academicYearId: 'y1',
        name: 'Học kì 2',
        startDate: '2027-01-18',
        endDate: '2027-06-30',
      }),
    );
    expect(await within(terms).findByText('Học kì 2 · 2026–2027')).toBeInTheDocument();
    expect(within(terms).queryByRole('form')).toBeNull();
  });

  it('shows the field the server refused', async () => {
    mockAcademic({
      'POST /api/admin/terms': apiError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
        { path: 'endDate', message: DATE_RANGE_MESSAGE },
      ]),
    });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const terms = await section('Kì học');

    await click.click(await within(terms).findByRole('button', { name: 'Thêm kì học' }));
    const form = within(terms).getByRole('form', { name: 'Thêm kì học' });
    await click.selectOptions(within(form).getByLabelText('Năm học'), 'y1');
    await click.type(within(form).getByLabelText('Tên kì học'), 'Học kì 2');
    await click.type(within(form).getByLabelText('Ngày bắt đầu'), '2027-06-30');
    await click.type(within(form).getByLabelText('Ngày kết thúc'), '2027-01-18');
    await click.click(within(form).getByRole('button', { name: 'Lưu' }));

    expect(await within(form).findByLabelText('Ngày kết thúc')).toHaveAccessibleDescription(
      DATE_RANGE_MESSAGE,
    );
  });

  it('closes a term from its edit form', async () => {
    const api = mockAcademic({ 'PATCH /api/admin/terms/t1': { ...TERM, status: 'da_ket_thuc' } });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const terms = await section('Kì học');

    await click.click(
      await within(terms).findByRole('button', { name: 'Sửa Học kì 1 · 2026–2027' }),
    );
    const form = within(terms).getByRole('form', { name: 'Sửa kì học' });
    expect(within(form).getByLabelText('Tên kì học')).toHaveValue('Học kì 1');
    await click.selectOptions(within(form).getByLabelText('Trạng thái'), 'da_ket_thuc');
    await click.click(within(form).getByRole('button', { name: 'Lưu' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/terms/t1')[0]?.body).toMatchObject({
        status: 'da_ket_thuc',
      }),
    );
  });

  it('asks before removing and shows why the server kept it', async () => {
    const api = mockAcademic({
      'DELETE /api/admin/years/y1': apiError(
        409,
        'CONFLICT',
        'Năm học này còn kì học, hãy xóa các kì học trước.',
      ),
    });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const years = await section('Năm học');

    await click.click(await within(years).findByRole('button', { name: 'Xóa 2026–2027' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Xóa năm học?' });
    await click.click(within(dialog).getByRole('button', { name: 'Xóa' }));

    expect(
      await within(years).findByText('Năm học này còn kì học, hãy xóa các kì học trước.'),
    ).toBeInTheDocument();
    expect(api.callsTo('DELETE /api/admin/years/y1')).toHaveLength(1);
  });

  it('guides the administrator when nothing exists yet', async () => {
    mockAcademic({
      'GET /api/admin/years': [],
      'GET /api/admin/terms': [],
      'GET /api/admin/subjects': [],
    });
    renderApp('/qt/hoc-vu');

    expect(
      await within(await section('Năm học')).findByText('Chưa có năm học nào'),
    ).toBeInTheDocument();
    expect(
      await within(await section('Kì học')).findByText(/Hãy tạo năm học trước/),
    ).toBeInTheDocument();
    expect(
      await within(await section('Môn học')).findByText('Chưa có môn học nào'),
    ).toBeInTheDocument();
  });

  it('offers a retry when a list cannot be loaded', async () => {
    let fail = true;
    mockAcademic({
      'GET /api/admin/subjects': () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.') : [SUBJECT],
    });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const subjects = await section('Môn học');

    const alert = await within(subjects).findByRole('alert');
    expect(alert).toHaveTextContent('Không tải được danh sách môn học');
    fail = false;
    await click.click(within(alert).getByRole('button', { name: 'Thử lại' }));
    expect(await within(subjects).findByText('Công nghệ phần mềm')).toBeInTheDocument();
  });
});

describe('academic settings page: finished terms (Q2, US-12)', () => {
  it('does not offer to reopen a finished term', async () => {
    mockAcademic({ 'GET /api/admin/terms': [{ ...TERM, status: 'da_ket_thuc' }] });
    renderApp('/qt/hoc-vu');
    const click = userEvent.setup();
    const terms = await section('Kì học');

    await click.click(
      await within(terms).findByRole('button', { name: 'Sửa Học kì 1 · 2026–2027' }),
    );
    const status = within(terms).getByLabelText('Trạng thái');
    expect(status).toBeDisabled();
    expect(status).toHaveAccessibleDescription('Kì học đã kết thúc không mở lại được.');
  });
});
