import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { expectNoHorizontalOverflow, LEARNER, signInAs, TEACHER } from './support';

/**
 * The required end-to-end scenarios of increment 3 (docs/test-plan.md, 4, 5, 8, 9, 10, 13).
 * The ones that wait for real time to pass run on the desktop project only.
 */

const SUBJECT = 'seed-mon-cnpm';
const TERM = 'seed-hoc-ky-1';
/** Kept for the desktop-only scenarios: no other test signs in with it. */
const SECOND_LEARNER = 'sv09@demo.local';

const opt = (id: string, text: string) => ({ id, text });

async function ok<T>(response: Awaited<ReturnType<Page['request']['post']>>, status = 201) {
  expect(response.status(), `${response.url()} ${await response.text()}`).toBe(status);
  return (await response.json()) as T;
}

interface SessionTimes {
  assignIn?: number;
  openIn: number;
  closeIn: number;
  durationMinutes: number;
  lateFullTime?: boolean;
  config?: Record<string, unknown>;
}

/** A class with the learners in it, an exam of the given questions, and sessions of it. */
async function setUp(
  browser: Browser,
  testInfo: TestInfo,
  drafts: object[],
  learners: string[] = [LEARNER],
) {
  const tag = `${testInfo.project.name} ${Date.now()} ${testInfo.title.slice(0, 20)}`;
  const teacher = await (await browser.newContext()).newPage();
  await signInAs(teacher, TEACHER);
  const pages: Page[] = [];
  for (const email of learners) {
    const page = await (await browser.newContext(testInfo.project.use)).newPage();
    await signInAs(page, email);
    pages.push(page);
  }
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
          config: times.config ?? {},
        },
      }),
    );
    return { id: session!.id, title: `${title} (${tag})` };
  };
  return { tag, teacher, learners: pages, schedule };
}

/** Starts the session from H3 and lands on the exam page. */
async function startFromPrepare(page: Page, sessionId: string) {
  await page.goto(`/ca-thi/${sessionId}/chuan-bi`);
  await page.getByRole('button', { name: 'Vào thi' }).click();
  await expect(page).toHaveURL(/\/lam-bai\/[^/]+$/);
  await expect(page.getByRole('timer')).toBeVisible();
}

const ONE_QUESTION = [
  {
    type: 'mot_dap_an',
    stem: 'Câu một đáp án',
    options: [opt('a', 'Đúng'), opt('b', 'Sai')],
    correct: 'a',
    points: 1,
  },
];

test.describe('Bản 3: các kịch bản làm bài bắt buộc', () => {
  test('kịch bản 5: làm đủ 4 loại câu trên điện thoại, nộp qua bảng câu hỏi, xem kết quả', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'Desktop Chrome', 'Kịch bản dành cho điện thoại.');
    const { learners, schedule } = await setUp(browser, testInfo, [
      ...ONE_QUESTION,
      {
        type: 'nhieu_dap_an',
        stem: 'Câu nhiều đáp án',
        options: [opt('a', 'Một'), opt('b', 'Hai'), opt('c', 'Ba')],
        correct: ['a', 'b'],
        points: 1,
      },
      {
        type: 'keo_tha',
        mode: 'dien_cho_trong',
        stem: 'Thủ đô của Việt Nam là [[1]].',
        items: [opt('i1', 'Hà Nội'), opt('i2', 'Huế')],
        correct: { '1': 'i1' },
        points: 1,
      },
      {
        type: 'keo_tha',
        mode: 'sap_xep',
        stem: 'Xếp theo thứ tự',
        items: [opt('i1', 'Bước một'), opt('i2', 'Bước hai')],
        correctOrder: ['i1', 'i2'],
        points: 1,
      },
      {
        type: 'noi_cap',
        stem: 'Nối con vật với tiếng kêu',
        left: [opt('l1', 'Chó'), opt('l2', 'Mèo')],
        right: [opt('r1', 'Gâu gâu'), opt('r2', 'Meo meo')],
        correct: { l1: 'r1', l2: 'r2' },
        points: 1,
      },
    ]);
    const session = await schedule('Đủ loại', {
      openIn: -60,
      closeIn: 3600,
      durationMinutes: 30,
      config: {
        shuffleQuestions: false,
        shuffleOptions: false,
        review: 'bai_lam',
        reviewAfter: null,
      },
    });
    const page = learners[0]!;
    await startFromPrepare(page, session.id);
    const next = () => page.getByRole('button', { name: 'Câu sau' }).click();

    await page.getByRole('radio', { name: /Đúng/ }).check();
    await next();
    await page.getByRole('checkbox', { name: /Một/ }).check();
    await page.getByRole('checkbox', { name: /Hai/ }).check();
    await next();
    // Tap a card, then the blank.
    await page.getByRole('button', { name: 'Hà Nội' }).click();
    await page.getByRole('button', { name: /^Chỗ trống 1/ }).click();
    await expect(page.getByRole('button', { name: /^Chỗ trống 1: Hà Nội/ })).toBeVisible();
    await next();
    await page.getByRole('button', { name: 'Giữ thứ tự này' }).click();
    await next();
    await page.getByLabel('Nối "Chó" với').selectOption({ label: 'Gâu gâu' });
    await page.getByLabel('Nối "Mèo" với').selectOption({ label: 'Meo meo' });
    await expectNoHorizontalOverflow(page, '/lam-bai/:id (nối cặp)');

    await page.getByRole('button', { name: /Bảng câu hỏi/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Bảng câu hỏi' });
    await expect(sheet.getByText('Đã làm 5/5 · đánh dấu 0 câu')).toBeVisible();
    await sheet.getByRole('button', { name: 'Nộp bài' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Nộp bài' }).click();

    await expect(page).toHaveURL(/\/ket-qua\//);
    await expect(page.getByText('Bạn xem được điểm và bài làm của mình.')).toBeVisible();
    await expect(page.getByText('Câu 5')).toBeVisible();
    await expect(page.getByText('Đáp án đúng', { exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page, '/ket-qua/:id');
  });

  test('kịch bản 8: vào thi muộn đủ thời lượng, hoặc cắt theo giờ đóng', async ({
    browser,
  }, testInfo) => {
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const full = await schedule('Đủ giờ', { openIn: -600, closeIn: 120, durationMinutes: 30 });
    const cut = await schedule('Cắt giờ', {
      openIn: -600,
      closeIn: 120,
      durationMinutes: 30,
      lateFullTime: false,
    });
    const page = learners[0]!;
    await startFromPrepare(page, full.id);
    await expect(page.getByRole('timer')).toHaveText(/(30:00|29:\d\d)/);
    await startFromPrepare(page, cut.id);
    await expect(page.getByRole('timer')).toHaveText(/0[0-2]:\d\d/);
  });

  test('kịch bản 4: tới giờ giao thì thấy ca trong Lịch thi, tới giờ mở thì nút Vào thi bật', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Chờ theo giờ thật: chỉ chạy một lần.');
    test.setTimeout(120_000);
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const session = await schedule('Theo giờ', {
      assignIn: 15,
      openIn: 35,
      closeIn: 600,
      durationMinutes: 5,
    });
    const page = learners[0]!;
    await page.goto('/lich-thi');
    await page.getByLabel('Kì học').selectOption('all');
    await expect(page.getByText(session.title)).toHaveCount(0);

    await expect(async () => {
      await page.reload();
      await page.getByLabel('Kì học').selectOption('all');
      await expect(page.getByText(session.title)).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 40_000 });
    const row = page.getByRole('listitem').filter({ hasText: session.title });
    await row.getByRole('link', { name: 'Xem chi tiết' }).click();
    await expect(page.getByText(/Mở sau/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
    // The countdown reaches the open time and the button turns on by itself.
    await expect(page.getByRole('button', { name: 'Vào thi' })).toBeEnabled({ timeout: 40_000 });
  });

  test('kịch bản 10: mất mạng 30 giây giữa bài, không mất đáp án, không tính vi phạm', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Chờ theo giờ thật: chỉ chạy một lần.');
    test.setTimeout(120_000);
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const session = await schedule('Mất mạng', { openIn: -60, closeIn: 3600, durationMinutes: 30 });
    const page = learners[0]!;
    await startFromPrepare(page, session.id);
    await page.context().setOffline(true);
    await expect(page.getByText('Mất kết nối, đáp án vẫn được lưu trên máy.')).toBeVisible();
    await page.waitForTimeout(30_000);
    await page.getByRole('radio', { name: /Sai/ }).check();
    // Still running while offline.
    await expect(page.getByRole('timer')).toBeVisible();
    await page.context().setOffline(false);
    await expect(page.getByTestId('save-status').first()).toContainText('Đã lưu', {
      timeout: 15_000,
    });
    await expect(page.getByText('Cảnh báo 0/3')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('radio', { name: /Sai/ })).toBeChecked();
  });

  test('kịch bản 9 và 13: hết giờ tự nộp (trình duyệt và máy chủ); đáp án chỉ hiện sau khi ca kết thúc', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Chờ theo giờ thật: chỉ chạy một lần.');
    test.setTimeout(300_000);
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION, [
      LEARNER,
      SECOND_LEARNER,
    ]);
    // Open until 70 seconds from now, one minute per attempt: over about 2 minutes from now.
    const session = await schedule('Hết giờ', {
      openIn: -10,
      closeIn: 70,
      durationMinutes: 1,
      config: { review: 'bai_lam_va_dap_an', reviewAfter: null },
    });
    const [stays, leaves] = learners as [Page, Page];

    // The second learner starts and closes the page: the server will submit for them.
    await startFromPrepare(leaves, session.id);
    await leaves.getByRole('radio', { name: /Đúng/ }).check();
    // The autosave sends it within 10 seconds; then the page is closed.
    await expect(leaves.getByTestId('save-status').first()).toContainText('Đã lưu', {
      timeout: 15_000,
    });
    await leaves.close();

    // The first keeps the page open until time is up.
    await startFromPrepare(stays, session.id);
    await stays.getByRole('radio', { name: /Đúng/ }).check();
    await expect(stays.getByText('Hết giờ, bài đã được nộp tự động.')).toBeVisible({
      timeout: 90_000,
    });
    await stays.getByRole('link', { name: 'Xem kết quả' }).click();
    // Before the session ends: the work, never the right answers (scenario 13).
    await expect(stays.getByText('Bạn xem được điểm và bài làm của mình.')).toBeVisible();
    await expect(stays.getByText('Đáp án đúng', { exact: true })).toHaveCount(0);

    // The server submits the closed page a minute after its deadline, within one more loop.
    const other = await (await browser.newContext()).newPage();
    await signInAs(other, SECOND_LEARNER);
    await expect
      .poll(
        async () => {
          const results = (await (await other.request.get('/api/me/results')).json()) as {
            title: string;
          }[];
          return results.some((item) => item.title === session.title);
        },
        { timeout: 150_000, intervals: [5000] },
      )
      .toBe(true);

    // Once the session is over, the right answers show.
    await expect(async () => {
      await stays.reload();
      await expect(stays.getByText('Đáp án đúng', { exact: true })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 120_000 });
  });
});
