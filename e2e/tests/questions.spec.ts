import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

test.describe('Bản 2: ngân hàng câu hỏi', () => {
  test('người dạy soạn câu nối cặp, xem trước, được cảnh báo trùng rồi xóa', async ({
    page,
  }, testInfo) => {
    const stem = `Nối mẫu thiết kế với mục đích (${testInfo.project.name} ${Date.now()})`;
    await signInAs(page, TEACHER);
    await page.goto('/gv/cau-hoi');
    await expect(page.getByRole('heading', { level: 1, name: 'Ngân hàng câu hỏi' })).toBeVisible();

    const writeQuestion = async () => {
      await page.getByRole('button', { name: 'Thêm câu hỏi' }).click();
      const form = page.getByRole('form', { name: 'Thêm câu hỏi' });
      await form.getByLabel('Loại câu').selectOption('noi_cap');
      await form.getByLabel('Nội dung câu hỏi').fill(stem);
      await form.getByLabel('Cột trái, cặp 1').fill('Strategy');
      await form.getByLabel('Cột phải, cặp 1').fill('Đổi thuật toán');
      await form.getByLabel('Cột trái, cặp 2').fill('Adapter');
      await form.getByLabel('Cột phải, cặp 2').fill('Đổi dịch vụ ngoài');
      // The preview is what a learner sees: both columns, no pairs made.
      const preview = form.getByRole('region', { name: 'Xem trước' });
      await expect(preview.getByText('Strategy')).toBeVisible();
      await expect(preview.getByLabel('Nối "Strategy" với')).toHaveValue('');
      await form.getByRole('button', { name: 'Lưu câu hỏi' }).click();
      return form;
    };

    await writeQuestion();
    const row = page.getByRole('listitem').filter({ hasText: stem });
    await expect(row).toBeVisible();
    await expect(row.getByText('Nối cặp')).toBeVisible();

    // The same stem again: warned, and skipped.
    const form = await writeQuestion();
    await expect(form.getByRole('alert')).toContainText('đã có câu cùng nội dung');
    await form.getByRole('button', { name: 'Bỏ qua' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: stem })).toHaveCount(1);

    await row.getByRole('button', { name: 'Xóa câu hỏi' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Xóa' }).click();
    await expect(row).toHaveCount(0);
  });

  test('trang ngân hàng câu hỏi và trình soạn dùng được ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv/cau-hoi');
    await expect(page.getByLabel('Môn học')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/cau-hoi');

    await page.getByRole('button', { name: 'Thêm câu hỏi' }).click();
    for (const kind of ['mot_dap_an', 'dien_cho_trong', 'sap_xep', 'noi_cap']) {
      await page.getByLabel('Loại câu').selectOption(kind);
      await expectNoHorizontalOverflow(page, `trình soạn (${kind})`);
    }
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    expect(serious, 'axe ở trình soạn câu hỏi').toEqual([]);
  });
});
