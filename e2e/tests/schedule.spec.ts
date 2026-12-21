import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow, LEARNER, signInAs, TEACHER } from './support';

const SUBJECT = 'seed-mon-cnpm';
const TERM = 'seed-hoc-ky-1';

async function json<T>(response: Awaited<ReturnType<Page['request']['post']>>, status = 201) {
  expect(response.status(), `${response.url()} ${await response.text()}`).toBe(status);
  return (await response.json()) as T;
}

test.describe('Bản 3: lịch thi của người học', () => {
  test('ca thi giao cho lớp hiện ở Lịch thi; hủy ca thì mất nút Vào thi', async ({
    browser,
  }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()}`;
    const teacher = await (await browser.newContext()).newPage();
    const learner = await (await browser.newContext(testInfo.project.use)).newPage();
    await signInAs(teacher, TEACHER);
    // Joining a class of its own changes nothing another test relies on.
    await signInAs(learner, LEARNER);

    const question = await json<{ id: string }>(
      await teacher.request.post('/api/questions', {
        data: {
          subjectId: SUBJECT,
          draft: {
            type: 'mot_dap_an',
            stem: `Câu lịch thi (${tag})`,
            options: [
              { id: 'a', text: 'Đúng' },
              { id: 'b', text: 'Sai' },
            ],
            correct: 'a',
            points: 1,
          },
        },
      }),
    );
    const exam = await json<{ id: string }>(
      await teacher.request.post('/api/exams', {
        data: { subjectId: SUBJECT, title: `Đề lịch thi (${tag})` },
      }),
    );
    await json(
      await teacher.request.patch(`/api/exams/${exam.id}`, {
        data: { items: [{ questionId: question.id }], status: 'san_sang' },
      }),
      200,
    );
    const classroom = await json<{ id: string; joinCode: string }>(
      await teacher.request.post('/api/classes', {
        data: { termId: TERM, subjectId: SUBJECT, name: `Lớp lịch thi (${tag})` },
      }),
    );
    await json(
      await learner.request.post('/api/classes/join', { data: { code: classroom.joinCode } }),
      200,
    );
    const now = Date.now();
    const [session] = await json<{ id: string }[]>(
      await teacher.request.post('/api/sessions', {
        data: {
          examId: exam.id,
          classroomIds: [classroom.id],
          title: `Ca đang mở (${tag})`,
          assignAt: null,
          openAt: new Date(now - 60_000).toISOString(),
          closeAt: new Date(now + 3_600_000).toISOString(),
          durationMinutes: 30,
        },
      }),
    );

    await learner.goto('/lich-thi');
    await learner.getByLabel('Kì học').selectOption('all');
    const row = learner.getByRole('listitem').filter({ hasText: `Ca đang mở (${tag})` });
    await expect(row.getByRole('link', { name: 'Vào thi' })).toBeVisible();
    await expectNoHorizontalOverflow(learner, '/lich-thi');

    await json(await teacher.request.post(`/api/sessions/${session!.id}/cancel`), 200);
    await learner.reload();
    await learner.getByLabel('Kì học').selectOption('all');
    await expect(row.getByText('Ca thi đã bị hủy')).toBeVisible();
    await expect(row.getByRole('link', { name: 'Vào thi' })).toHaveCount(0);
  });

  test('người học vào thi từ Lịch thi; tải lại thì vẫn là bài cũ', async ({
    browser,
  }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()} vào thi`;
    const teacher = await (await browser.newContext()).newPage();
    const learner = await (await browser.newContext(testInfo.project.use)).newPage();
    await signInAs(teacher, TEACHER);
    await signInAs(learner, LEARNER);
    const question = await json<{ id: string }>(
      await teacher.request.post('/api/questions', {
        data: {
          subjectId: SUBJECT,
          draft: {
            type: 'mot_dap_an',
            stem: `Câu vào thi (${tag})`,
            options: [
              { id: 'a', text: 'Đúng' },
              { id: 'b', text: 'Sai' },
            ],
            correct: 'a',
            points: 1,
          },
        },
      }),
    );
    const exam = await json<{ id: string }>(
      await teacher.request.post('/api/exams', {
        data: { subjectId: SUBJECT, title: `Đề vào thi (${tag})` },
      }),
    );
    await json(
      await teacher.request.patch(`/api/exams/${exam.id}`, {
        data: { items: [{ questionId: question.id }], status: 'san_sang' },
      }),
      200,
    );
    const classroom = await json<{ id: string; joinCode: string }>(
      await teacher.request.post('/api/classes', {
        data: { termId: TERM, subjectId: SUBJECT, name: `Lớp vào thi (${tag})` },
      }),
    );
    await json(
      await learner.request.post('/api/classes/join', { data: { code: classroom.joinCode } }),
      200,
    );
    const now = Date.now();
    await json(
      await teacher.request.post('/api/sessions', {
        data: {
          examId: exam.id,
          classroomIds: [classroom.id],
          title: `Ca vào thi (${tag})`,
          assignAt: null,
          openAt: new Date(now - 60_000).toISOString(),
          closeAt: new Date(now + 3_600_000).toISOString(),
          durationMinutes: 30,
          // A reload leaves the page, which a proctored session counts (05, ADR 0011): this
          // scenario is about the attempt surviving the reload, so it is not proctored.
          config: { proctoring: { enabled: false } },
        },
      }),
    );

    await learner.goto('/lich-thi');
    await learner.getByLabel('Kì học').selectOption('all');
    const row = learner.getByRole('listitem').filter({ hasText: `Ca vào thi (${tag})` });
    await row.getByRole('link', { name: 'Vào thi' }).click();
    await expect(
      learner.getByRole('heading', { level: 1, name: `Ca vào thi (${tag})` }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(learner, '/ca-thi/:id/chuan-bi');
    await learner.getByRole('button', { name: 'Vào thi' }).click();
    await expect(learner).toHaveURL(/\/lam-bai\/[^/]+$/);
    const attemptUrl = learner.url();
    await expect(learner.getByRole('timer')).toBeVisible();
    await learner.getByRole('radio', { name: /Đúng/ }).check();
    await expect(learner.getByRole('radio', { name: /Đúng/ })).toBeChecked();
    await expectNoHorizontalOverflow(learner, '/lam-bai/:id');
    if (testInfo.project.name !== 'Desktop Chrome') {
      // On a phone the only Submit button is in the question sheet.
      await expect(learner.getByRole('button', { name: 'Nộp bài' })).toHaveCount(0);
      await learner.getByRole('button', { name: /Bảng câu hỏi/ }).click();
      await expect(
        learner.getByRole('dialog').getByRole('button', { name: 'Nộp bài' }),
      ).toBeVisible();
      await learner.keyboard.press('Escape');
    } else {
      await expect(learner.getByRole('button', { name: 'Nộp bài' })).toBeVisible();
    }

    // The network goes: the page says so, the answer stays; it comes back and the answer is sent.
    await learner.context().setOffline(true);
    await expect(learner.getByText('Mất kết nối, đáp án vẫn được lưu trên máy.')).toBeVisible();
    await learner.getByRole('radio', { name: /Sai/ }).check();
    await learner.context().setOffline(false);
    await expect(learner.getByText('Mất kết nối, đáp án vẫn được lưu trên máy.')).toHaveCount(0);
    await expect(learner.getByTestId('save-status').first()).toContainText('Đã lưu');
    await learner.reload();
    await expect(learner.getByRole('radio', { name: /Sai/ })).toBeChecked();
    // Losing the network is never a counted violation (US-28 criterion 3).
    await expect(learner.getByText('Cảnh báo 0/3')).toBeVisible();

    // Back on H3, the attempt in progress is offered again, never a second one.
    await learner.goBack();
    await learner.reload();
    await learner.getByRole('button', { name: 'Làm tiếp' }).click();
    await expect(learner).toHaveURL(attemptUrl);

    // Submitting: asked once, then done; the attempt cannot be taken again.
    if (testInfo.project.name !== 'Desktop Chrome') {
      await learner.getByRole('button', { name: /Bảng câu hỏi/ }).click();
      await learner.getByRole('dialog').getByRole('button', { name: 'Nộp bài' }).click();
    } else {
      await learner.getByRole('button', { name: 'Nộp bài' }).click();
    }
    const confirm = learner.getByRole('alertdialog', { name: 'Nộp bài?' });
    await expect(confirm).toContainText('Còn 0 câu chưa làm');
    await confirm.getByRole('button', { name: 'Nộp bài' }).click();
    await expect(learner).toHaveURL(/\/ket-qua\//);
    // Default review: the score now, the work and answers a day after the session ends.
    await expect(learner.getByText('Thang 10')).toBeVisible();
    await expect(learner.getByText(/Bài làm và đáp án đúng sẽ mở lúc/)).toBeVisible();
    await expectNoHorizontalOverflow(learner, '/ket-qua/:id');
    await learner.goto(attemptUrl);
    await expect(learner.getByText('Bài làm này đã được nộp.')).toBeVisible();
  });

  test('người học đang mở trang thấy chuông báo ca thi mới, không cần tải lại', async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const tag = `${testInfo.project.name} ${Date.now()} chuông`;
    const teacher = await (await browser.newContext()).newPage();
    const learner = await (await browser.newContext(testInfo.project.use)).newPage();
    await signInAs(teacher, TEACHER);
    await signInAs(learner, LEARNER);
    const question = await json<{ id: string }>(
      await teacher.request.post('/api/questions', {
        data: {
          subjectId: SUBJECT,
          draft: {
            type: 'mot_dap_an',
            stem: `Câu chuông (${tag})`,
            options: [
              { id: 'a', text: 'Đúng' },
              { id: 'b', text: 'Sai' },
            ],
            correct: 'a',
            points: 1,
          },
        },
      }),
    );
    const exam = await json<{ id: string }>(
      await teacher.request.post('/api/exams', {
        data: { subjectId: SUBJECT, title: `Đề chuông (${tag})` },
      }),
    );
    await json(
      await teacher.request.patch(`/api/exams/${exam.id}`, {
        data: { items: [{ questionId: question.id }], status: 'san_sang' },
      }),
      200,
    );
    const classroom = await json<{ id: string; joinCode: string }>(
      await teacher.request.post('/api/classes', {
        data: { termId: TERM, subjectId: SUBJECT, name: `Lớp chuông (${tag})` },
      }),
    );
    await json(
      await learner.request.post('/api/classes/join', { data: { code: classroom.joinCode } }),
      200,
    );

    await learner.goto('/lich-thi');
    await expect(learner.getByRole('heading', { level: 1, name: 'Lịch thi' })).toBeVisible();
    const now = Date.now();
    await json(
      await teacher.request.post('/api/sessions', {
        data: {
          examId: exam.id,
          classroomIds: [classroom.id],
          title: `Ca chuông (${tag})`,
          assignAt: null,
          openAt: new Date(now + 3_600_000).toISOString(),
          closeAt: new Date(now + 7_200_000).toISOString(),
          durationMinutes: 30,
        },
      }),
    );
    // The loop runs every 30 seconds; the notice comes over the socket.
    const bell = learner.getByRole('button', { name: /^Thông báo, \d+ chưa đọc$/ });
    await expect(bell).toBeVisible({ timeout: 45_000 });
    await bell.click();
    // The other browsers share this learner: their notices may come first; the panel updates live.
    await expect(
      learner.getByRole('dialog').getByText(`Có ca thi mới: Ca chuông (${tag})`),
    ).toBeVisible({ timeout: 45_000 });
  });
});
