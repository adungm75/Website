import type { DraftDetail, Subject } from '@app/shared';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });
const SUBJECTS: Subject[] = [{ id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' }];

const DRAFT: DraftDetail = {
  id: 'd1',
  subject: { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' },
  source: 'dan',
  status: 'nhap',
  original: 'Câu 1. X?\nA. 1\nB. 2\nĐáp án: A',
  questions: [
    {
      line: 1,
      draft: {
        type: 'mot_dap_an',
        stem: 'X?',
        options: [
          { id: 'a', text: '1' },
          { id: 'b', text: '2' },
        ],
        correct: 'a',
        points: 1,
      },
    },
  ],
  errors: [],
  duplicates: [],
  examId: null,
  createdAt: '2026-12-01T03:00:00.000Z',
};

describe('import, step 1 (G4, US-43 to US-45)', () => {
  it('counts the pasted questions as one types, then saves them as a draft and opens it', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/drafts': [],
      'POST /api/imports/text': DRAFT,
      'GET /api/drafts/d1': DRAFT,
    });
    renderApp('/gv/nhap-de');
    const user = userEvent.setup();
    const pasted = 'Câu 1. X?\nA. 1\nB. 2\nĐáp án: A\n\nCâu 2. Y?\nA. 1\nB. 2';

    expect(await screen.findByRole('list', { name: 'Các bước nhập đề' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nội dung đề'), { target: { value: pasted } });
    expect(await screen.findByText(/Nhận ra 2 câu, 1 câu có lỗi/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tách câu và xem trước' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Vui lòng chọn môn học trước.');
    expect(api.callsTo('POST /api/imports/text')).toHaveLength(0);

    await screen.findByRole('option', { name: 'CNPM · Công nghệ phần mềm' });
    await user.selectOptions(screen.getByLabelText('Môn học'), 's1');
    await user.click(screen.getByRole('button', { name: 'Tách câu và xem trước' }));
    expect(await screen.findByText('1 câu hợp lệ · 0 câu lỗi')).toBeInTheDocument();
    expect(api.callsTo('POST /api/imports/text')[0]?.body).toEqual({
      subjectId: 's1',
      text: pasted,
    });
  });

  it('uploads a file for the chosen subject and says why one is refused', async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/drafts': [],
      'POST /api/imports/file': () =>
        Response.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'File không đọc được. Hãy dùng file Word .docx.',
            },
          },
          { status: 400 },
        ),
    });
    renderApp('/gv/nhap-de');
    const user = userEvent.setup();

    await screen.findByRole('option', { name: 'CNPM · Công nghệ phần mềm' });
    await user.selectOptions(screen.getByLabelText('Môn học'), 's1');
    await user.upload(
      screen.getByLabelText('Hoặc tải file Word, Excel'),
      new File(['x'], 'đề.docx'),
    );
    await user.click(screen.getByRole('button', { name: 'Đọc file và xem trước' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('File không đọc được');
    expect(api.callsTo('POST /api/imports/file')[0]?.path).toBe(
      `/api/imports/file?subjectId=s1&name=${encodeURIComponent('đề.docx')}`,
    );
    expect(screen.getByRole('link', { name: 'Tải file mẫu Excel' })).toHaveAttribute(
      'href',
      '/api/imports/template.xlsx',
    );
  });

  it('lists the drafts still waiting for "Tạo đề"', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/subjects': SUBJECTS,
      'GET /api/drafts': [
        {
          id: 'd1',
          subject: DRAFT.subject,
          source: 'word',
          questionCount: 12,
          errorCount: 2,
          createdAt: DRAFT.createdAt,
        },
      ],
    });
    renderApp('/gv/nhap-de');
    expect(await screen.findByRole('link', { name: 'CNPM · File Word · 12 câu' })).toHaveAttribute(
      'href',
      '/gv/nhap-de/d1',
    );
    expect(screen.getByText(/2 câu lỗi/)).toBeInTheDocument();
  });
});
