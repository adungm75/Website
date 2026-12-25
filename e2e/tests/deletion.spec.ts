import { expect, test } from '@playwright/test';
import { ONE_QUESTION, setUp } from './exam-setup';
import { ADMIN, expectNoHorizontalOverflow, signInAs } from './support';

test('quản trị viên xóa ca thi, lớp và đề đã có ca; người dạy thì không', async ({
  browser,
  page,
}, info) => {
  const { teacher, tag, schedule } = await setUp(browser, info, ONE_QUESTION, []);
  await schedule('Ca 1', { openIn: 600, closeIn: 1200, durationMinutes: 5 });
  await schedule('Ca 2', { openIn: 600, closeIn: 1200, durationMinutes: 5 });

  for (const path of ['/gv/lop', '/gv/de-thi', '/gv/ca-thi']) {
    await teacher.goto(path);
    const rows = teacher.getByRole('listitem').filter({ hasText: tag });
    await expect(rows.first()).toBeVisible();
    await expect(rows.getByRole('button', { name: /^Xóa/ })).toHaveCount(0);
  }

  await signInAs(page, ADMIN);
  for (const [path, label, left] of [
    ['/gv/ca-thi', 'Xóa ca', 1],
    ['/gv/lop', 'Xóa lớp', 0],
    ['/gv/de-thi', 'Xóa đề', 0],
  ] as const) {
    await page.goto(path);
    const rows = page.getByRole('listitem').filter({ hasText: tag });
    await rows
      .first()
      .getByRole('button', { name: new RegExp(`^${label}`) })
      .click();
    await page.getByRole('alertdialog').getByRole('button', { name: label, exact: true }).click();
    await expect(rows).toHaveCount(left);
    await expectNoHorizontalOverflow(page, path);
  }
  // The class took its other session with it.
  await page.goto('/gv/ca-thi');
  await expect(page.getByRole('heading', { level: 1, name: 'Ca thi' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: tag })).toHaveCount(0);
});
