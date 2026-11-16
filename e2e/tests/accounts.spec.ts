import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  ADMIN,
  expectNoHorizontalOverflow,
  LEARNER,
  mailedCode,
  mailpitIsUp,
  ownLearner,
  signInAs,
  signInWithForm,
  TEACHER,
} from './support';

test.describe('Bản 1: tài khoản', () => {
  test('kịch bản 1: quản trị viên đăng nhập và cấp quyền người dạy cho một tài khoản', async ({
    page,
    browser,
  }, testInfo) => {
    const learner = ownLearner(testInfo, 10); // sv10, sv11, sv12

    await page.goto('/dang-nhap');
    await signInWithForm(page, ADMIN);
    await expect(page).toHaveURL(/\/qt\/nguoi-dung$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Người dùng' })).toBeVisible();

    await page.getByLabel('Tìm theo tên, email, số điện thoại hoặc mã').fill(learner);
    await page.getByRole('button', { name: 'Tìm' }).click();
    const row = page.getByRole('listitem').filter({ hasText: learner });
    await expect(row.getByText('Sinh viên', { exact: true })).toBeVisible();

    await row.getByRole('button', { name: 'Cấp quyền giảng viên' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Cấp quyền giảng viên?' });
    await dialog.getByRole('button', { name: 'Cấp quyền' }).click();
    await expect(row.getByRole('button', { name: 'Thu quyền giảng viên' })).toBeVisible();
    await expect(row.getByText('Giảng viên', { exact: true })).toBeVisible();

    // The account now opens the teacher screens.
    const teacherContext = await browser.newContext();
    const teacherPage = await teacherContext.newPage();
    await teacherPage.goto('/dang-nhap');
    await signInWithForm(teacherPage, learner);
    await expect(teacherPage).toHaveURL(/\/gv$/);
    await expect(teacherPage.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible();
    await teacherContext.close();
  });

  test('người học không vào được trang và API của người dạy, quản trị', async ({ page }) => {
    await signInAs(page, LEARNER);

    for (const path of ['/gv', '/qt/nguoi-dung']) {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Bạn không có quyền xem trang này' }),
      ).toBeVisible();
    }
    await page.getByRole('link', { name: 'Về trang của tôi' }).click();
    await expect(page).toHaveURL(/\/lich-thi$/);

    expect((await page.request.get('/api/admin/users')).status()).toBe(403);
  });

  test('khách bị đưa tới trang đăng nhập rồi quay lại đúng trang đã hỏi', async ({ page }) => {
    await page.goto('/ket-qua');
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Fket-qua$/);

    await signInWithForm(page, LEARNER);

    await expect(page).toHaveURL(/\/ket-qua$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Kết quả' })).toBeVisible();
  });

  test('đăng nhập sai báo lỗi bằng tiếng Việt và ở lại trang đăng nhập', async ({
    page,
  }, testInfo) => {
    await page.goto('/dang-nhap');
    const project = testInfo.project.name.replace(/\W/g, '').toLowerCase();
    await signInWithForm(page, `khong-co-${project}@example.com`, 'sai-mat-khau');
    await expect(page.getByRole('alert')).toHaveText('Email hoặc mật khẩu không đúng.');
    await expect(page).toHaveURL(/\/dang-nhap$/);
  });

  test('đăng ký bằng email, xác minh bằng mã trong thư, rồi đăng xuất', async ({
    page,
  }, testInfo) => {
    test.skip(!(await mailpitIsUp()), 'Cần Mailpit để đọc mã xác minh (dev.cmd services)');
    const email = `e2e-${testInfo.project.name.replace(/\W/g, '').toLowerCase()}-${Date.now()}@example.com`;

    await page.goto('/dang-ky');
    await page.getByLabel('Họ và tên').fill('Người Dùng Thử');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill('Matkhau@e2e123');
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();

    await page.getByLabel('Mã xác minh').fill(await mailedCode(email));
    await page.getByRole('button', { name: 'Xác minh' }).click();

    // A new account is a learner and lands on the learner start page.
    await expect(page).toHaveURL(/\/lich-thi$/);
    await page.goto('/tai-khoan');
    await expect(page.getByLabel('Họ và tên')).toHaveValue('Người Dùng Thử');
    await expect(page.getByText(email)).toBeVisible();

    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(page).toHaveURL(/\/dang-nhap$/);
    await page.goto('/tai-khoan');
    await expect(page).toHaveURL(/\/dang-nhap\?next=%2Ftai-khoan$/);
  });

  test('trang tài khoản: sửa hồ sơ và thấy lại sau khi tải lại trang', async ({
    page,
  }, testInfo) => {
    await signInAs(page, ownLearner(testInfo, 3)); // sv03, sv04, sv05
    await page.goto('/tai-khoan');

    await page.getByLabel('Họ và tên').fill('Tên Đã Sửa');
    await page.getByLabel('Ngày sinh').fill('2005-03-09');
    await page.getByRole('button', { name: 'Lưu hồ sơ' }).click();
    await expect(page.getByText('Đã lưu hồ sơ.')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Họ và tên')).toHaveValue('Tên Đã Sửa');
    await expect(page.getByLabel('Ngày sinh')).toHaveValue('2005-03-09');
    await expect(page.getByLabel('Mã sinh viên')).toHaveValue(/^23100\d\d$/);
  });

  test('đăng nhập nhanh bằng tài khoản mẫu khi phát triển', async ({ page }) => {
    await page.goto('/dang-nhap');
    await page.getByRole('link', { name: /Đăng nhập nhanh/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Đăng nhập nhanh' })).toBeVisible();

    await page.getByRole('button', { name: new RegExp(TEACHER.replace('.', '\\.')) }).click();

    await expect(page).toHaveURL(/\/gv$/);
  });

  test('các trang tài khoản dùng được ở 360 px và không có lỗi truy cập nghiêm trọng', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });

    const check = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page, path);
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical',
      );
      expect(serious, `axe ở ${path}`).toEqual([]);
    };

    for (const path of ['/dang-nhap', '/dang-ky', '/quen-mat-khau', '/dev/dang-nhap-nhanh']) {
      await check(path);
    }
    await signInAs(page, ADMIN);
    for (const path of ['/tai-khoan', '/qt/nguoi-dung']) {
      await check(path);
    }
    // Touch targets on the user list are at least 44 px high (section 10.1).
    const button = page.getByRole('button', { name: /quyền giảng viên/ }).first();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});
