import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

const SUBJECT = 'seed-mon-cnpm';

test.describe('Bản 6: trợ lý AI (MockProvider)', () => {
  test('kịch bản 14: trợ lý trả lời dần, soạn bộ đề nháp rồi tạo đề', async ({
    page,
  }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()}`;
    await signInAs(page, TEACHER);
    await page.goto('/gv/tro-ly-ai');
    await expect(page.getByText(/Đã dùng \d+\/\d+ lượt hôm nay/)).toBeVisible();

    // A question: the mock answers piece by piece.
    await page.getByLabel('Câu hỏi cho trợ lý').fill('Kiểm thử hộp đen là gì?');
    await page.getByRole('button', { name: 'Gửi' }).click();
    const log = page.getByRole('log', { name: 'Tin nhắn' });
    await expect(log).toContainText('câu trả lời mẫu');
    await expect(page.getByRole('button', { name: 'Gửi' })).toBeVisible();

    // A question set of every kind, from the form.
    await page.getByRole('button', { name: 'Soạn bộ đề' }).click();
    await page.getByLabel('Môn học').selectOption(SUBJECT);
    await page.getByLabel('Chủ đề').fill(`biểu đồ UML (${tag})`);
    await page.getByLabel('Số câu').fill('6');
    for (const kind of await page.getByRole('checkbox').all()) await kind.check();
    await page.getByRole('button', { name: 'Bắt đầu soạn' }).click();
    const draft = page.getByRole('list', { name: 'Các câu đã tách' });
    await expect(draft.getByRole('listitem', { name: /^Câu \d+$/ })).toHaveCount(6);
    await expect(page.getByText('6 câu hợp lệ · 0 câu lỗi', { exact: false })).toBeVisible();

    // One card written again, one removed.
    await draft
      .getByRole('listitem', { name: 'Câu 1' })
      .getByRole('button', { name: 'Tạo lại câu này' })
      .click();
    await expect(page.getByRole('button', { name: 'Tạo lại câu này' }).first()).toBeEnabled();
    await draft
      .getByRole('listitem', { name: 'Câu 6' })
      .getByRole('button', { name: 'Xóa' })
      .click();
    await expect(draft.getByRole('listitem', { name: /^Câu \d+$/ })).toHaveCount(5);

    await page.getByLabel('Tên đề').fill(`Đề AI (${tag})`);
    await page.getByRole('button', { name: 'Tạo đề' }).click();
    await expect(page.getByText(/Đã tạo đề với 5 câu/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Lên lịch ca thi' })).toBeVisible();
  });

  test('trang trợ lý dùng được ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv/tro-ly-ai');
    await expect(page.getByRole('heading', { level: 1, name: 'Trợ lý AI' })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/tro-ly-ai');
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    expect(serious, 'axe ở trang trợ lý').toEqual([]);
  });
});
