import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

/** Serious or critical axe findings on the page as it is now. */
async function seriousAxe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
}

test.describe('Bản 7: tổng quan, báo cáo, hệ thống', () => {
  test('G1 tổng quan của người dạy ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv');
    await expect(page.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Bản nháp chờ duyệt' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Ca thi hôm nay' })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv');
    expect(await seriousAxe(page), 'axe ở G1').toEqual([]);
  });

  test('G9 báo cáo theo kì ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv/bao-cao');
    await expect(page.getByRole('heading', { level: 1, name: 'Báo cáo' })).toBeVisible();
    await expect(page.getByText(/ca thi$/).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/bao-cao');
    expect(await seriousAxe(page), 'axe ở G9 báo cáo').toEqual([]);
  });

  test('Q3 hệ thống: quản trị viên đổi hạn mức AI và thấy dòng nhật ký', async ({ page }) => {
    await signInAs(page, ADMIN);
    await page.goto('/qt/he-thong');
    const ai = page.getByRole('form', { name: 'Trợ lý AI' });
    const limit = ai.getByLabel('Hạn mức mỗi người dạy (lượt mỗi ngày)');
    const before = await limit.inputValue();
    const next = before === '49' ? '50' : '49';
    await limit.fill(next);
    await ai.getByRole('button', { name: 'Lưu cấu hình AI' }).click();
    await expect(ai.getByText('Đã lưu cấu hình AI.')).toBeVisible();

    const log = page.getByRole('region', { name: 'Nhật ký' });
    await log.getByLabel('Hành động').selectOption('settings.ai');
    await log.getByRole('button', { name: 'Lọc', exact: true }).click();
    await expect(
      log.getByRole('listitem').filter({ hasText: 'Đổi cấu hình AI' }).first(),
    ).toBeVisible();

    // Put it back, so a second run starts from the same value.
    await limit.fill(before);
    await ai.getByRole('button', { name: 'Lưu cấu hình AI' }).click();
    await expect(ai.getByText('Đã lưu cấu hình AI.')).toBeVisible();
  });

  test('Q1 người dùng và danh sách ca thi ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, ADMIN);
    for (const [path, title] of [
      ['/qt/nguoi-dung', 'Người dùng'],
      ['/gv/ca-thi', 'Ca thi'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expectNoHorizontalOverflow(page, path);
      expect(await seriousAxe(page), `axe ở ${path}`).toEqual([]);
    }
  });

  test('Q3 dùng được ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, ADMIN);
    await page.goto('/qt/he-thong');
    await expect(page.getByRole('form', { name: 'Mặc định giám sát' })).toBeVisible();
    await expect(page.getByRole('form', { name: 'Trợ lý AI' })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/qt/he-thong');
    expect(await seriousAxe(page), 'axe ở Q3').toEqual([]);
  });
});
