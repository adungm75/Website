import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

const SUBJECT = 'seed-mon-cnpm';
const TERM = 'seed-hoc-ky-1';

/** A ready exam with one question, and a class of the seeded term, through the API. */
async function examAndClass(page: Page, tag: string) {
  const question = await page.request.post('/api/questions', {
    data: {
      subjectId: SUBJECT,
      draft: {
        type: 'mot_dap_an',
        stem: `Câu của ca thi (${tag})`,
        options: [
          { id: 'a', text: 'Đúng' },
          { id: 'b', text: 'Sai' },
        ],
        correct: 'a',
        points: 1,
      },
    },
  });
  expect(question.status()).toBe(201);
  const exam = await page.request.post('/api/exams', {
    data: { subjectId: SUBJECT, title: `Đề lên lịch (${tag})` },
  });
  expect(exam.status()).toBe(201);
  const examId = ((await exam.json()) as { id: string }).id;
  const ready = await page.request.patch(`/api/exams/${examId}`, {
    data: {
      items: [{ questionId: ((await question.json()) as { id: string }).id }],
      status: 'san_sang',
    },
  });
  expect(ready.status()).toBe(200);
  const classroom = await page.request.post('/api/classes', {
    data: { termId: TERM, subjectId: SUBJECT, name: `Lớp lên lịch (${tag})` },
  });
  expect(classroom.status()).toBe(201);
  return examId;
}

/** `YYYY-MM-DDTHH:mm` in Vietnam time, `days` from now. */
function vietnamWallTime(days: number, hour: number): string {
  const date = new Date(Date.now() + days * 86_400_000 + 7 * 3_600_000);
  return `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00`;
}

test.describe('Bản 3: lên lịch ca thi', () => {
  test('người dạy giao đề cho một lớp, thấy dải thời gian, rồi hủy ca', async ({
    page,
  }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()}`;
    await signInAs(page, TEACHER);
    const examId = await examAndClass(page, tag);

    await page.goto(`/gv/ca-thi/moi?examId=${examId}`);
    const form = page.getByRole('form', { name: 'Lên lịch ca thi' });
    await form.getByLabel(`Lớp lên lịch (${tag})`, { exact: false }).check();
    await form.getByLabel('Giờ mở').fill(vietnamWallTime(1, 8));
    await form.getByLabel(/Giờ đóng/).fill(vietnamWallTime(1, 9));
    const timeline = page.getByRole('region', { name: 'Dải thời gian' });
    await expect(timeline.getByText('Ngay khi lưu')).toBeVisible();
    await expect(timeline.getByText(/^09:45 · /)).toBeVisible();
    await form.getByRole('button', { name: 'Tạo ca thi' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Ca thi' })).toBeVisible();
    const row = page.getByRole('listitem').filter({ hasText: `Lớp lên lịch (${tag})` });
    await expect(row.getByText('Đã giao')).toBeVisible();
    await row.getByRole('button', { name: /^Hủy / }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Hủy ca thi' }).click();
    await expect(row.getByText('Đã hủy')).toBeVisible();
    await expect(row.getByRole('button', { name: /^Hủy / })).toHaveCount(0);
  });

  test('biểu mẫu lên lịch dùng được ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv/ca-thi/moi');
    await expect(page.getByRole('form', { name: 'Lên lịch ca thi' })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/ca-thi/moi');
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    expect(serious, 'axe ở biểu mẫu lên lịch').toEqual([]);
  });
});
