import { fireEvent, screen, within } from '@testing-library/react';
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
});
