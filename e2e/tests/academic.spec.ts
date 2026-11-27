import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ADMIN, expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

test.describe('Bản 2: học vụ', () => {
  test('quản trị viên thêm môn học, người dạy thấy nó, rồi xóa đi', async ({
    page,
    browser,
  }, testInfo) => {
    // The school type is shared by every project running at the same time, so it stays put;
    // each project works on a subject of its own.
    const code = `E2E${testInfo.project.name.replace(/\W/g, '').slice(0, 6).toUpperCase()}${Date.now() % 100000}`;
    await signInAs(page, ADMIN);
    await page.goto('/qt/hoc-vu');
    await expect(page.getByRole('heading', { level: 1, name: 'Học vụ' })).toBeVisible();
    // The seeded term is listed.
    await expect(
      page.getByRole('region', { name: 'Kì học' }).getByText(/Học kì 1 · 2026–2027/),
    ).toBeVisible();

    const subjects = page.getByRole('region', { name: 'Môn học' });
    await subjects.getByRole('button', { name: 'Thêm môn học' }).click();
    const form = subjects.getByRole('form', { name: 'Thêm môn học' });
    await form.getByLabel('Mã môn').fill(code);
    await form.getByLabel('Tên môn').fill('Môn thử E2E');
    await form.getByRole('button', { name: 'Lưu' }).click();
    await expect(subjects.getByRole('listitem').filter({ hasText: code })).toBeVisible();

    const teacherContext = await browser.newContext();
    const teacherPage = await teacherContext.newPage();
    await signInAs(teacherPage, TEACHER);
    const list = (await (await teacherPage.request.get('/api/subjects')).json()) as {
      code: string;
    }[];
    expect(list.map((subject) => subject.code)).toContain(code);
    await teacherContext.close();

    const row = subjects.getByRole('listitem').filter({ hasText: code });
    await row.getByRole('button', { name: 'Xóa Môn thử E2E' }).click();
    await page
      .getByRole('alertdialog', { name: 'Xóa môn học?' })
      .getByRole('button', { name: 'Xóa' })
      .click();
    await expect(row).toHaveCount(0);
  });

  test('trang học vụ dùng được ở 360 px và không có lỗi truy cập nghiêm trọng', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, ADMIN);
    await page.goto('/qt/hoc-vu');
    await expect(page.getByLabel('Tên trường')).not.toHaveValue('');
    await expect(
      page.getByRole('region', { name: 'Kì học' }).getByText(/Học kì 1 · 2026–2027/),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page, '/qt/hoc-vu');

    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    expect(serious, 'axe ở /qt/hoc-vu').toEqual([]);
    const edit = page.getByRole('button', { name: /^Sửa / }).first();
    expect((await edit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
  test('người dạy thấy bộ chọn kì học ở thanh đầu trang, kể cả ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv');
    const picker = page.getByRole('combobox', { name: 'Kì học' });
    await expect(picker).toHaveValue(/.+/);
    await expect(picker.locator('option:checked')).toHaveText('Học kì 1 · 2026–2027');
    await expectNoHorizontalOverflow(page, '/gv');

    // The choice stays when the teacher moves on.
    await page.goto('/gv/lop');
    await expect(picker.locator('option:checked')).toHaveText('Học kì 1 · 2026–2027');
    expect((await picker.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});
