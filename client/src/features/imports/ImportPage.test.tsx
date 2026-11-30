import type { ImportFileResult } from '@app/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });

describe('pasting questions (G4, US-43)', () => {
  it('reads the pasted text and points at the wrong lines', async () => {
    mockApi({ 'GET /api/me': TEACHER });
    renderApp('/gv/nhap-de');

    const box = await screen.findByLabelText('Nội dung đề');
    fireEvent.change(box, {
      target: {
        value: [
          'Câu 1. Một cộng một?',
          'A. 1',
          'B. 2',
          'Đáp án: B',
          'Điểm: 0,5',
          '',
          'Câu 2. Hai cộng hai?',
          'A. 3',
          'B. 4',
          'Đáp án: E',
        ].join('\n'),
      },
    });

    expect(await screen.findByText('1 câu hợp lệ · 1 câu lỗi')).toBeInTheDocument();
    expect(
      screen.getByText('Câu 2 (dòng 10), đáp án đúng: Đáp án E không có trong các lựa chọn.'),
    ).toBeInTheDocument();
    const items = within(screen.getByRole('region', { name: 'Kết quả tách câu' })).getAllByRole(
      'listitem',
    );
    expect(items.at(-2)).toHaveTextContent('Câu 1 · dòng 1 · Một đáp án · 0,5 điểm');
    expect(items.at(-2)).toHaveTextContent('Đáp án: B');
  });

  it('puts the text of a Word file in the box, read as if pasted', async () => {
    const word: ImportFileResult = {
      source: 'word',
      text: 'Câu 1. X?\nA. 1\nB. 2\nĐáp án: A',
      questions: [],
      errors: [],
    };
    const api = mockApi({ 'GET /api/me': TEACHER, 'POST /api/imports/file': word });
    renderApp('/gv/nhap-de');
    const user = userEvent.setup();

    await user.upload(
      await screen.findByLabelText('Hoặc tải file Word, Excel'),
      new File(['docx'], 'đề thi.docx'),
    );
    await user.click(screen.getByRole('button', { name: 'Đọc file' }));

    expect(await screen.findByText('1 câu hợp lệ · 0 câu lỗi')).toBeInTheDocument();
    expect(screen.getByLabelText('Nội dung đề')).toHaveValue(word.text);
    expect(api.callsTo('POST /api/imports/file')[0]?.path).toContain(
      `name=${encodeURIComponent('đề thi.docx')}`,
    );
    expect(screen.getByRole('link', { name: 'Tải file mẫu Excel' })).toHaveAttribute(
      'href',
      '/api/imports/template.xlsx',
    );
  });

  it('shows the questions of a sheet with their rows, and why a file is refused', async () => {
    const sheet: ImportFileResult = {
      source: 'excel',
      text: null,
      questions: [
        {
          row: 2,
          draft: {
            type: 'noi_cap',
            stem: 'Nối thuật ngữ.',
            left: [
              { id: 'l1', text: 'SRS' },
              { id: 'l2', text: 'UML' },
            ],
            right: [
              { id: 'r1', text: 'Đặc tả' },
              { id: 'r2', text: 'Mô hình' },
            ],
            correct: { l1: 'r1', l2: 'r2' },
            points: 1,
          },
        },
      ],
      errors: [],
    };
    const api = mockApi({ 'GET /api/me': TEACHER, 'POST /api/imports/file': sheet });
    renderApp('/gv/nhap-de');
    const user = userEvent.setup();
    const input = await screen.findByLabelText('Hoặc tải file Word, Excel');

    await user.upload(input, new File(['xlsx'], 'cau-hoi.xlsx'));
    await user.click(screen.getByRole('button', { name: 'Đọc file' }));
    const result = await screen.findByRole('region', { name: 'Kết quả đọc file Excel' });
    expect(within(result).getByText(/Câu 1 · hàng 2 · Nối cặp/)).toBeInTheDocument();

    api.reply('POST /api/imports/file', () =>
      Response.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'File không đọc được. Hãy dùng file Word .docx.',
          },
        },
        { status: 400 },
      ),
    );
    await user.upload(input, new File(['not a zip'], 'hong.docx'));
    await user.click(screen.getByRole('button', { name: 'Đọc file' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('File không đọc được');
  });

  it('says so when a file holds no question', async () => {
    const empty: ImportFileResult = { source: 'excel', text: null, questions: [], errors: [] };
    mockApi({ 'GET /api/me': TEACHER, 'POST /api/imports/file': empty });
    renderApp('/gv/nhap-de');
    const user = userEvent.setup();

    await user.upload(
      await screen.findByLabelText('Hoặc tải file Word, Excel'),
      new File(['xlsx'], 'trong.xlsx'),
    );
    await user.click(screen.getByRole('button', { name: 'Đọc file' }));
    expect(await screen.findByRole('status')).toHaveTextContent('File không có câu hỏi nào');
  });
});
