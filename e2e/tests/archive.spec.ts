import { expect, test } from '@playwright/test';
import { ONE_QUESTION, setUp } from './exam-setup';
import { ADMIN, signInAs } from './support';

test('quản trị viên xóa lớp và đề chưa dùng sau khi xác nhận', async ({ browser, page }, info) => {
  const { tag } = await setUp(browser, info, ONE_QUESTION, []);
  await signInAs(page, ADMIN);
  for (const [path, label] of [
    ['/gv/lop', 'Xóa lớp'],
    ['/gv/de-thi', 'Xóa đề'],
  ] as const) {
    await page.goto(path);
    const row = page.getByRole('listitem').filter({ hasText: tag });
    await row.getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: label, exact: true }).click();
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Đã lưu trữ' })).toBeVisible();
    await expect(row).toHaveCount(0);
  }
});

test('lưu trữ và khôi phục lớp và đề đã dùng', async ({ browser }, info) => {
  const { teacher, tag, schedule } = await setUp(browser, info, ONE_QUESTION, []);
  const session = await schedule('Lưu trữ', { openIn: 600, closeIn: 1200, durationMinutes: 5 });
  expect((await teacher.request.post('/api/sessions/' + session.id + '/cancel')).ok()).toBe(true);
  for (const path of ['/gv/lop', '/gv/de-thi']) {
    await teacher.goto(path);
    const row = teacher.getByRole('listitem').filter({ hasText: tag });
    const archived = teacher.getByRole('checkbox', { name: 'Đã lưu trữ' });
    for (const label of ['Lưu trữ', 'Khôi phục']) {
      await row.getByRole('button', { name: label, exact: true }).click();
      await teacher
        .getByRole('alertdialog')
        .getByRole('button', { name: label, exact: true })
        .click();
      await expect(row).toHaveCount(0);
      await archived.click();
      await expect(row).toBeVisible();
    }
  }
});
