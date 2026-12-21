import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ADMIN, expectNoHorizontalOverflow, LEARNER, signInAs, TEACHER } from './support';

test.describe('Bản 0: nền tảng', () => {
  test('trang chủ hiện tên hệ thống, nối được máy chủ và dẫn tới trang đăng nhập', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Thi trắc nghiệm' })).toBeVisible();
    // The whole chain works: browser -> Vite proxy -> Express -> MySQL.
    await expect(page.getByText('Máy chủ hoạt động bình thường')).toBeVisible();

    await page.getByRole('link', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/dang-nhap$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Đăng nhập' })).toBeVisible();
    await expect(page).toHaveTitle('Đăng nhập · Thi trắc nghiệm');
  });

  test('giao diện dùng chữ Be Vietnam Pro, màu chính #2563EB và không có logo', async ({
    page,
  }) => {
    await page.goto('/');
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCSS('color', 'rgb(37, 99, 235)');
    await expect(heading).toHaveCSS('font-family', /Be Vietnam Pro/);
    await expect(page.getByRole('link', { name: 'Đăng nhập' })).toHaveCSS(
      'background-color',
      'rgb(37, 99, 235)',
    );
    // The self-hosted font really loads (no CDN at run time).
    await expect
      .poll(() => page.evaluate(() => document.fonts.check('700 16px "Be Vietnam Pro"')))
      .toBe(true);
    await expect(page.locator('img')).toHaveCount(0);
  });

  test('người học: thanh tab ở dưới trên điện thoại, thanh ngang ở trên trên máy tính', async ({
    page,
    isMobile,
  }) => {
    await signInAs(page, LEARNER);
    await page.goto('/lich-thi');
    const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
    await expect(nav.getByRole('link')).toHaveText(['Lịch thi', 'Lớp', 'Kết quả', 'Tài khoản']);
    await expect(nav.getByRole('link', { name: 'Lịch thi' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const box = (await nav.boundingBox())!;
    const viewport = page.viewportSize()!;
    if (isMobile) {
      expect(box.y + box.height).toBeGreaterThan(viewport.height - 2);
      // Touch targets are at least 44 px high (section 10.1).
      const tab = (await nav.getByRole('link', { name: 'Lớp' }).boundingBox())!;
      expect(tab.height).toBeGreaterThanOrEqual(44);
    } else {
      expect(box.y).toBeLessThan(60);
    }

    await nav.getByRole('link', { name: 'Kết quả' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Kết quả' })).toBeVisible();
  });

  test('người dạy: thanh bên trên máy tính, ngăn kéo trên điện thoại', async ({
    page,
    isMobile,
  }) => {
    await signInAs(page, TEACHER);
    await page.goto('/gv');
    await expect(page.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible();

    if (isMobile) {
      await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeHidden();
      await page.getByRole('button', { name: 'Mở menu điều hướng' }).click();
    }
    const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
    await expect(nav.getByRole('link')).toHaveText([
      'Trang chủ',
      'Lớp học',
      'Ngân hàng câu hỏi',
      'Trợ lý AI',
      'Đề thi',
      'Ca thi',
      'Báo cáo',
    ]);

    await expect(nav.getByRole('link', { name: 'Trợ lý AI' })).toHaveAttribute(
      'href',
      '/gv/tro-ly-ai',
    );
    await nav.getByRole('link', { name: 'Ngân hàng câu hỏi' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ngân hàng câu hỏi' })).toBeVisible();
    if (isMobile) {
      await expect(page.getByRole('dialog')).toBeHidden(); // the drawer closes after navigating
    }
  });

  test('chế độ thi không có điều hướng', async ({ page }) => {
    await signInAs(page, LEARNER);
    await page.goto('/lam-bai/bai-mau');
    await expect(page.getByRole('heading', { level: 1, name: 'Làm bài' })).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByRole('link')).toHaveCount(0);
  });

  test('dùng được ở chiều rộng 360 px, không tràn ngang', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const check = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page, path);
    };

    await check('/');
    await check('/dang-nhap');
    await signInAs(page, LEARNER);
    await check('/lich-thi');
    await signInAs(page, ADMIN);
    await check('/gv/ca-thi/ca-mau/giam-sat');
    await check('/qt/hoc-vu');
  });

  test('không có lỗi truy cập nghiêm trọng (axe)', async ({ page }) => {
    const check = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical',
      );
      expect(serious, `axe ở ${path}`).toEqual([]);
    };

    await check('/');
    await check('/dang-nhap');
    await signInAs(page, LEARNER);
    await check('/lich-thi');
    await check('/lam-bai/bai-mau');
    await signInAs(page, ADMIN);
    await check('/gv');
    await check('/qt/he-thong');
  });

  test('đường dẫn lạ hiện trang "Không tìm thấy trang"', async ({ page }) => {
    await page.goto('/khong-co-trang-nay');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Không tìm thấy trang' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Về trang chủ' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
