import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, ownLearner, signInAs, TEACHER } from './support';

test.describe('Bản 2: lớp học', () => {
  test('kịch bản 2: người dạy tạo lớp, người học vào bằng mã, người dạy xóa khỏi lớp', async ({
    page,
    browser,
  }, testInfo) => {
    const learner = ownLearner(testInfo, 6); // sv06, sv07, sv08
    const name = `Lớp E2E ${testInfo.project.name} ${Date.now()}`;

    // The teacher creates a class in the current term and reads its join code.
    await signInAs(page, TEACHER);
    await page.goto('/gv/lop');
    await page.getByRole('button', { name: 'Tạo lớp' }).click();
    const form = page.getByRole('form', { name: 'Tạo lớp' });
    await form.getByLabel('Tên lớp học phần').fill(name);
    await form.getByLabel('Môn học').selectOption({ label: 'CNPM · Công nghệ phần mềm' });
    await form.getByRole('button', { name: 'Tạo lớp' }).click();
    await page.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    const code = (await page.getByTestId('join-code').textContent())!.trim();
    expect(code).toMatch(/^[A-Z2-9]{8}$/);

    // The learner joins on a phone-sized screen, typing the code in lower case.
    const learnerContext = await browser.newContext({ viewport: { width: 360, height: 740 } });
    const learnerPage = await learnerContext.newPage();
    await signInAs(learnerPage, learner);
    await learnerPage.goto('/lop');
    await learnerPage.getByLabel('Mã tham gia').fill(code.toLowerCase());
    await learnerPage.getByRole('button', { name: 'Vào lớp' }).click();
    await expect(learnerPage.getByText(`Đã vào lớp ${name}.`)).toBeVisible();
    await expect(learnerPage.getByRole('listitem').filter({ hasText: name })).toBeVisible();
    await expectNoHorizontalOverflow(learnerPage, '/lop');

    // The teacher sees the new member and removes them again.
    await page.reload();
    const member = page.getByRole('listitem').filter({ hasText: learner });
    await expect(member).toBeVisible();
    await member.getByRole('button', { name: /khỏi lớp$/ }).click();
    await page
      .getByRole('alertdialog', { name: 'Xóa khỏi lớp?' })
      .getByRole('button', { name: 'Xóa khỏi lớp' })
      .click();
    await expect(member).toHaveCount(0);

    await learnerPage.reload();
    await expect(learnerPage.getByRole('listitem').filter({ hasText: name })).toHaveCount(0);
    await learnerContext.close();
  });

  test('trang lớp dùng được ở 360 px và không có lỗi truy cập nghiêm trọng', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const check = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('list').first()).toBeVisible();
      await expectNoHorizontalOverflow(page, path);
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical',
      );
      expect(serious, `axe ở ${path}`).toEqual([]);
    };

    await signInAs(page, TEACHER);
    await check('/gv/lop');
    await page.context().clearCookies();
    await signInAs(page, ownLearner(testInfo, 6));
    await check('/lop');
  });
});
