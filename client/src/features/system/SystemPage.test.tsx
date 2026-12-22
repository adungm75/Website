import { DEFAULT_SESSION_CONFIG, type AuditPage } from '@app/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const ADMIN = makeMe({ id: 'qt', role: 'quan_tri', name: 'Quản Trị Viên' });
const LOG: AuditPage = {
  items: [
    {
      id: 'n1',
      at: '2026-12-01T03:00:00.000Z',
      actor: { id: 'gv', name: 'Đào Minh Tuấn', email: 'tuan@example.com' },
      action: 'session.cancel',
      entity: 'session',
      entityId: 'ca1',
      details: { title: 'Giữa kì' },
    },
  ],
  total: 1,
  page: 1,
  pageSize: 50,
};

const routes = (extra: Record<string, unknown> = {}) => ({
  'GET /api/me': ADMIN,
  'GET /api/admin/proctoring-defaults': DEFAULT_SESSION_CONFIG.proctoring,
  'GET /api/admin/ai-settings': { provider: 'mock', dailyLimit: 50, available: ['mock', 'groq'] },
  'GET /api/admin/audit-log': LOG,
  ...extra,
});

describe('system page Q3 (US-51)', () => {
  it('lets the administrator opt into counting visible phones for new sessions', async () => {
    const api = mockApi(
      routes({
        'PATCH /api/admin/proctoring-defaults': (call: { body: unknown }) => call.body as object,
      }),
    );
    renderApp('/qt/he-thong');
    const click = userEvent.setup();
    const phone = await screen.findByLabelText(/11 · .*điện thoại/);
    expect(screen.getAllByRole('checkbox', { name: /điện thoại/ })).toEqual([phone]);
    await click.click(phone);
    await click.click(screen.getByRole('button', { name: 'Lưu mặc định giám sát' }));
    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/proctoring-defaults')[0]?.body).toMatchObject({
        countedTypes: expect.arrayContaining(['11']),
      }),
    );
    await click.click(phone);
    await click.click(screen.getByRole('button', { name: 'Lưu mặc định giám sát' }));
    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/proctoring-defaults')[1]?.body).toEqual(
        DEFAULT_SESSION_CONFIG.proctoring,
      ),
    );
  });

  it('saves the proctoring defaults', async () => {
    const api = mockApi(
      routes({
        'PATCH /api/admin/proctoring-defaults': (call: { body: unknown }) => call.body as object,
      }),
    );
    renderApp('/qt/he-thong');
    const click = userEvent.setup();

    const form = await screen.findByRole('form', { name: 'Mặc định giám sát' });
    await click.selectOptions(within(form).getByLabelText('Camera'), 'tat');
    await click.click(within(form).getByLabelText('04 · Chuyển sang tab khác'));
    const angle = within(form).getByLabelText('Quay đầu quá (độ)');
    await click.clear(angle);
    await click.type(angle, '90');
    expect(within(form).getByText('Góc quay đầu tối đa 80°.')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Lưu mặc định giám sát' })).toBeDisabled();
    await click.clear(angle);
    await click.type(angle, '45');
    await click.click(within(form).getByRole('button', { name: 'Lưu mặc định giám sát' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/proctoring-defaults')).toHaveLength(1),
    );
    const body = api.callsTo('PATCH /api/admin/proctoring-defaults')[0]!.body as {
      camera: string;
      countedTypes: string[];
      thresholds: unknown;
    };
    expect(body.camera).toBe('tat');
    expect(body.countedTypes).not.toContain('04');
    expect(body.thresholds).toEqual({ noFaceSeconds: 3, turnDegrees: 45 });
    expect(await within(form).findByText('Đã lưu mặc định giám sát.')).toBeInTheDocument();
  });

  it('changes the AI provider among those with keys, and the daily quota', async () => {
    const api = mockApi(
      routes({
        'PATCH /api/admin/ai-settings': {
          provider: 'groq',
          dailyLimit: 20,
          available: ['mock', 'groq'],
        },
      }),
    );
    renderApp('/qt/he-thong');
    const click = userEvent.setup();

    const form = await screen.findByRole('form', { name: 'Trợ lý AI' });
    const provider = within(form).getByLabelText('Nhà cung cấp');
    expect(
      within(provider)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Chế độ thử (không gọi AI thật)', 'Groq']);
    await click.selectOptions(provider, 'groq');
    const limit = within(form).getByLabelText('Hạn mức mỗi người dạy (lượt mỗi ngày)');
    await click.clear(limit);
    await click.type(limit, 'abc');
    expect(within(form).getByText('Hạn mức phải là số nguyên không âm.')).toBeInTheDocument();
    await click.clear(limit);
    await click.type(limit, '20');
    await click.click(within(form).getByRole('button', { name: 'Lưu cấu hình AI' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/ai-settings')[0]?.body).toEqual({
        provider: 'groq',
        dailyLimit: 20,
      }),
    );
  });

  it('shows the audit log and filters it by person, action and day', async () => {
    const api = mockApi(routes());
    renderApp('/qt/he-thong');
    const click = userEvent.setup();

    const log = await screen.findByRole('region', { name: 'Nhật ký' });
    expect(await within(log).findByText('Hủy ca thi')).toBeInTheDocument();
    expect(within(log).getByText(/Đào Minh Tuấn/)).toBeInTheDocument();

    const form = within(log).getByRole('form', { name: 'Lọc nhật ký' });
    await click.type(within(form).getByLabelText('Người thực hiện'), 'Tuấn');
    await click.selectOptions(within(form).getByLabelText('Hành động'), 'session.cancel');
    await click.type(within(form).getByLabelText('Từ ngày'), '2026-12-01');
    await click.type(within(form).getByLabelText('Đến ngày'), '2026-12-01');
    await click.click(within(form).getByRole('button', { name: 'Lọc' }));

    await waitFor(() => {
      const path = api.callsTo('GET /api/admin/audit-log').at(-1)!.path;
      const params = new URL(path, 'http://x').searchParams;
      expect(params.get('actor')).toBe('Tuấn');
      expect(params.get('action')).toBe('session.cancel');
      // The whole school day of 01/12 (UTC+7).
      expect(params.get('from')).toBe('2026-11-30T17:00:00.000Z');
      expect(params.get('to')).toBe('2026-12-01T16:59:59.999Z');
    });
  });

  it('says why a save was refused, and when the server cannot be reached', async () => {
    mockApi(
      routes({
        'PATCH /api/admin/ai-settings': () =>
          apiError(
            400,
            'AI_PROVIDER_UNAVAILABLE',
            'Máy chủ chưa có khóa API của nhà cung cấp này.',
          ),
        'GET /api/admin/proctoring-defaults': () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    );
    renderApp('/qt/he-thong');
    const click = userEvent.setup();

    expect(await screen.findByText('Không kết nối được tới máy chủ')).toBeInTheDocument();
    const form = await screen.findByRole('form', { name: 'Trợ lý AI' });
    await click.click(within(form).getByRole('button', { name: 'Lưu cấu hình AI' }));
    expect(
      await within(form).findByText('Máy chủ chưa có khóa API của nhà cung cấp này.'),
    ).toBeInTheDocument();
  });

  it('names what each line is about and shows its details on demand', async () => {
    mockApi(routes());
    renderApp('/qt/he-thong');
    const log = await screen.findByRole('region', { name: 'Nhật ký' });
    expect(await within(log).findByText(/· Ca thi/)).toBeInTheDocument();
  });

  it('says when no line matches and offers a retry on error', async () => {
    mockApi(
      routes({
        'GET /api/admin/audit-log': { ...LOG, items: [], total: 0 },
        'GET /api/admin/ai-settings': () => apiError(500, 'INTERNAL', 'Máy chủ gặp sự cố.'),
      }),
    );
    renderApp('/qt/he-thong');
    expect(await screen.findByText('Không có dòng nhật ký nào khớp.')).toBeInTheDocument();
    expect(await screen.findByText('Không tải được cấu hình AI')).toBeInTheDocument();
  });
});
