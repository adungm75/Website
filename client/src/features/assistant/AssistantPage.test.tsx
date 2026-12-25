import type { AiUsage, DraftDetail, GeneratedDraft, Subject } from '@app/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });
const SUBJECTS: Subject[] = [{ id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' }];
const USAGE: AiUsage = { used: 12, limit: 50, provider: 'groq' };
const opts = [
  { id: 'a', text: 'Hộp đen' },
  { id: 'b', text: 'Hộp trắng' },
];

const DRAFT: DraftDetail = {
  id: 'd1',
  subject: { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' },
  source: 'ai',
  status: 'nhap',
  original: null,
  questions: [
    {
      draft: {
        type: 'mot_dap_an',
        stem: 'Kiểm thử dựa trên đặc tả là?',
        options: opts,
        correct: 'a',
        points: 1,
      },
    },
    {
      draft: {
        type: 'mot_dap_an',
        stem: 'Kiểm thử dựa trên mã là?',
        options: opts,
        correct: 'b',
        points: 1,
      },
    },
  ],
  errors: [],
  duplicates: [],
  examId: null,
  createdAt: '2026-12-01T03:00:00.000Z',
};

/** A server-sent event answer, one chunk per event. */
function events(...items: { event: string; data: unknown }[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const { event, data } of items) {
        controller.enqueue(
          new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      }
      controller.close();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

const base = {
  'GET /api/me': TEACHER,
  'GET /api/subjects': SUBJECTS,
  'GET /api/ai/usage': USAGE,
  'GET /api/ai/sessions': [],
};

describe('AI assistant (G5, US-47)', () => {
  it('says how many turns are used and that what is sent leaves the server', async () => {
    mockApi(base);
    renderApp('/gv/tro-ly-ai');
    expect(await screen.findByText('Đã dùng 12/50 lượt hôm nay')).toBeInTheDocument();
    expect(screen.getByText(/rời máy chủ của trường/)).toBeInTheDocument();
  });

  it('streams the answer to a question as it comes', async () => {
    const api = mockApi({
      ...base,
      'POST /api/ai/sessions': {
        id: 'p1',
        title: 'Cuộc trò chuyện mới',
        updatedAt: '',
        messages: [],
      },
      'POST /api/ai/sessions/p1/chat': () =>
        events(
          { event: 'delta', data: { text: 'Kiểm thử hộp đen ' } },
          { event: 'delta', data: { text: 'dựa trên đặc tả.' } },
          { event: 'done', data: { usage: { ...USAGE, used: 13 } } },
        ),
    });
    renderApp('/gv/tro-ly-ai');
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Câu hỏi cho trợ lý'), 'Kiểm thử hộp đen là gì?');
    await user.click(screen.getByRole('button', { name: 'Gửi' }));
    const log = await screen.findByRole('log', { name: 'Tin nhắn' });
    expect(await within(log).findByText('Kiểm thử hộp đen dựa trên đặc tả.')).toBeInTheDocument();
    expect(within(log).getByText('Kiểm thử hộp đen là gì?')).toBeInTheDocument();
    expect(await screen.findByText('Đã dùng 13/50 lượt hôm nay')).toBeInTheDocument();
    expect(api.callsTo('POST /api/ai/sessions/p1/chat')[0]?.body).toEqual({
      message: 'Kiểm thử hộp đen là gì?',
    });
  });

  it('writes a question set from the form, shows the draft and writes one card again', async () => {
    const generated: GeneratedDraft = {
      sessionId: 'p1',
      draft: DRAFT,
      usage: { ...USAGE, used: 13 },
    };
    const again: GeneratedDraft = {
      sessionId: 'p1',
      draft: {
        ...DRAFT,
        questions: [
          DRAFT.questions[0]!,
          { draft: { ...DRAFT.questions[1]!.draft, stem: 'Kiểm thử hộp trắng dựa vào?' } },
        ],
      },
      usage: { ...USAGE, used: 14 },
    };
    const api = mockApi({
      ...base,
      'POST /api/ai/generate': generated,
      'POST /api/ai/drafts/d1/regenerate': again,
    });
    renderApp('/gv/tro-ly-ai');
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Soạn bộ đề' }));
    await user.type(screen.getByLabelText('Chủ đề'), 'kiểm thử phần mềm');
    await user.selectOptions(screen.getByLabelText('Độ khó'), 'trung_binh');
    await screen.findByRole('option', { name: 'CNPM · Công nghệ phần mềm' });
    await user.selectOptions(screen.getByLabelText('Môn học'), 's1');
    await user.click(screen.getByRole('button', { name: 'Bắt đầu soạn' }));

    const second = await screen.findByRole('listitem', { name: 'Câu 2' });
    expect(api.callsTo('POST /api/ai/generate')[0]?.body).toEqual({
      subjectId: 's1',
      topic: 'kiểm thử phần mềm',
      count: 10,
      kinds: ['mot_dap_an'],
      difficulty: 'trung_binh',
    });
    expect(screen.getByText('Đã dùng 13/50 lượt hôm nay')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tạo đề' })).toBeInTheDocument();

    await user.click(within(second).getByRole('button', { name: 'Tạo lại câu này' }));
    expect(await screen.findByText('Kiểm thử hộp trắng dựa vào?')).toBeInTheDocument();
    expect(api.callsTo('POST /api/ai/drafts/d1/regenerate')[0]?.body).toEqual({
      index: 1,
      topic: 'kiểm thử phần mềm',
      sessionId: 'p1',
    });
    expect(screen.getByText('Đã dùng 14/50 lượt hôm nay')).toBeInTheDocument();
  });

  it('says when the daily quota is used up', async () => {
    mockApi({
      ...base,
      'POST /api/ai/generate': () =>
        apiError(
          429,
          'AI_QUOTA',
          'Bạn đã dùng hết 50 lượt trợ lý AI hôm nay. Hạn mức được tính lại từ 0 giờ.',
        ),
    });
    renderApp('/gv/tro-ly-ai');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Soạn bộ đề' }));
    await screen.findByRole('option', { name: 'CNPM · Công nghệ phần mềm' });
    await user.selectOptions(screen.getByLabelText('Môn học'), 's1');
    await user.type(screen.getByLabelText('Chủ đề'), 'UML');
    await user.click(screen.getByRole('button', { name: 'Bắt đầu soạn' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('dùng hết 50 lượt');
    // The request is still in the form.
    await user.click(screen.getByRole('button', { name: 'Soạn bộ đề' }));
    expect(screen.getByLabelText('Chủ đề')).toHaveValue('UML');
  });

  it('sends with Enter, keeps Shift+Enter for a new line and gives a failed question back', async () => {
    const api = mockApi({
      ...base,
      'POST /api/ai/sessions': { id: 'p1', title: '', updatedAt: '', messages: [] },
      'POST /api/ai/sessions/p1/chat': () => apiError(503, 'AI_UNAVAILABLE', 'Trợ lý đang bận.'),
    });
    renderApp('/gv/tro-ly-ai');
    const user = userEvent.setup();
    const box = await screen.findByLabelText('Câu hỏi cho trợ lý');
    await user.type(box, 'Dòng 1{Shift>}{Enter}{/Shift}Dòng 2');
    expect(api.callsTo('POST /api/ai/sessions/p1/chat')).toHaveLength(0);
    await user.type(box, '{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Trợ lý đang bận.');
    expect(api.callsTo('POST /api/ai/sessions/p1/chat')[0]?.body).toEqual({
      message: 'Dòng 1\nDòng 2',
    });
    expect(box).toHaveValue('Dòng 1\nDòng 2');
  });

  it('opens an earlier conversation, with Markdown and its draft', async () => {
    mockApi({
      ...base,
      'GET /api/ai/sessions': [{ id: 'p9', title: 'Kiểm thử', updatedAt: '' }],
      'GET /api/ai/sessions/p9': {
        id: 'p9',
        title: 'Kiểm thử',
        updatedAt: '',
        messages: [
          { role: 'user', content: 'Các mức kiểm thử?', at: '', kind: 'chat' },
          {
            role: 'assistant',
            content: '- **Đơn vị**\n- Tích hợp\n\n<b>thô</b> ![x](https://vi.du/x.png)',
            at: '',
            kind: 'chat',
          },
          { role: 'user', content: 'Soạn 2 câu: kiểm thử', at: '', kind: 'generate' },
          { role: 'assistant', content: 'Đã soạn 2 câu.', at: '', kind: 'generate', draftId: 'd1' },
        ],
      },
      'GET /api/drafts/d1': DRAFT,
    });
    renderApp('/gv/tro-ly-ai');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Kiểm thử' }));
    const log = await screen.findByRole('log', { name: 'Tin nhắn' });
    expect(within(log).getByText('Đơn vị').tagName).toBe('STRONG');
    expect(within(log).getAllByRole('listitem')).toHaveLength(2);
    expect(log.querySelector('img, b')).toBeNull();
    await user.click(within(log).getByRole('button', { name: 'Mở bản nháp' }));
    expect(await screen.findByRole('listitem', { name: 'Câu 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Đóng bản nháp' }));
    expect(screen.queryByRole('listitem', { name: 'Câu 2' })).not.toBeInTheDocument();
  });
});
