import { expect, type Browser, type Page, type TestInfo } from '@playwright/test';
import { LEARNER, signInAs, TEACHER } from './support';

/** Building blocks of the exam scenarios: a class, an exam, sessions of it. */

export const SUBJECT = 'seed-mon-cnpm';
export const TERM = 'seed-hoc-ky-1';
/** Kept for the desktop-only scenarios: no other test signs in with it. */
export const SECOND_LEARNER = 'sv09@demo.local';

export const opt = (id: string, text: string) => ({ id, text });

export async function ok<T>(response: Awaited<ReturnType<Page['request']['post']>>, status = 201) {
  expect(response.status(), `${response.url()} ${await response.text()}`).toBe(status);
  return (await response.json()) as T;
}

export interface SessionTimes {
  assignIn?: number;
  openIn: number;
  closeIn: number;
  durationMinutes: number;
  lateFullTime?: boolean;
  config?: Record<string, unknown>;
}

/** The learner agrees to proctoring (US-40), to the version the server shows now. */
export async function agreeToProctoring(page: Page) {
  const { version } = await ok<{ version: string }>(await page.request.get('/api/me/consent'), 200);
  await ok(await page.request.post('/api/me/consent', { data: { version } }), 200);
}

/** A class with the learners in it, an exam of the given questions, and sessions of it. */
export async function setUp(
  browser: Browser,
  testInfo: TestInfo,
  drafts: object[],
  learners: string[] = [LEARNER],
  options: {
    /** Whether the learners agreed to proctoring already (US-40). */
    agreed?: boolean;
    /** Learners already signed in (new accounts), joined to the class as they are. */
    signedIn?: Page[];
  } = {},
) {
  const tag = `${testInfo.project.name} ${Date.now()} ${testInfo.title.slice(0, 20)}`;
  const teacher = await (await browser.newContext()).newPage();
  await signInAs(teacher, TEACHER);
  const pages: Page[] = [];
  for (const email of learners) {
    const page = await (await browser.newContext(testInfo.project.use)).newPage();
    await signInAs(page, email);
    if (options.agreed ?? true) await agreeToProctoring(page);
    pages.push(page);
  }
  pages.push(...(options.signedIn ?? []));
  const ids: string[] = [];
  for (const draft of drafts) {
    const question = await ok<{ id: string }>(
      await teacher.request.post('/api/questions', {
        data: {
          subjectId: SUBJECT,
          draft: { ...draft, stem: `${(draft as { stem: string }).stem} (${tag})` },
        },
      }),
    );
    ids.push(question.id);
  }
  const exam = await ok<{ id: string }>(
    await teacher.request.post('/api/exams', {
      data: { subjectId: SUBJECT, title: `Đề (${tag})` },
    }),
  );
  await ok(
    await teacher.request.patch(`/api/exams/${exam.id}`, {
      data: { items: ids.map((questionId) => ({ questionId })), status: 'san_sang' },
    }),
    200,
  );
  const classroom = await ok<{ id: string; joinCode: string }>(
    await teacher.request.post('/api/classes', {
      data: { termId: TERM, subjectId: SUBJECT, name: `Lớp (${tag})` },
    }),
  );
  for (const page of pages) {
    await ok(
      await page.request.post('/api/classes/join', { data: { code: classroom.joinCode } }),
      200,
    );
  }
  const schedule = async (title: string, times: SessionTimes) => {
    const now = Date.now();
    const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
    const [session] = await ok<{ id: string }[]>(
      await teacher.request.post('/api/sessions', {
        data: {
          examId: exam.id,
          classroomIds: [classroom.id],
          title: `${title} (${tag})`,
          assignAt: times.assignIn === undefined ? null : at(times.assignIn),
          openAt: at(times.openIn),
          closeAt: at(times.closeIn),
          durationMinutes: times.durationMinutes,
          lateFullTime: times.lateFullTime ?? true,
          // Only opt in to camera or fullscreen when the scenario handles their prompts.
          config: {
            ...times.config,
            proctoring: {
              camera: 'tat',
              fullscreen: false,
              ...(times.config?.proctoring as Record<string, unknown> | undefined),
            },
          },
        },
      }),
    );
    return { id: session!.id, title: `${title} (${tag})` };
  };
  return { tag, teacher, learners: pages, schedule };
}

/** Starts the session from H3 and lands on the exam page. */
export async function startFromPrepare(page: Page, sessionId: string) {
  await page.goto(`/ca-thi/${sessionId}/chuan-bi`);
  await page.getByRole('button', { name: 'Vào thi' }).click();
  await expect(page).toHaveURL(/\/lam-bai\/[^/]+$/);
  await expect(page.getByRole('timer')).toBeVisible();
}

export const ONE_QUESTION = [
  {
    type: 'mot_dap_an',
    stem: 'Câu một đáp án',
    options: [opt('a', 'Đúng'), opt('b', 'Sai')],
    correct: 'a',
    points: 1,
  },
];
