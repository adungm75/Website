import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

const SUBJECT = 'seed-mon-cnpm';
const TERM = 'seed-hoc-ky-1';

test.describe('Bản 6: nhập đề', () => {
  test('kịch bản 3: dán đề có một câu sai, sửa trên thẻ, tạo đề rồi lên lịch ca thi', async ({
    page,
  }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()}`;
    await signInAs(page, TEACHER);
    const classroom = await page.request.post('/api/classes', {
      data: { termId: TERM, subjectId: SUBJECT, name: `Lớp nhập đề (${tag})` },
    });
    expect(classroom.status()).toBe(201);

    await page.goto('/gv/nhap-de');
    await page.getByLabel('Môn học').selectOption(SUBJECT);
    await page
      .getByLabel('Nội dung đề')
      .fill(
        [
          `Câu 1. Mô hình nào chia hệ thống thành nhiều bản tăng trưởng? (${tag})`,
          'A. Mô hình thác nước',
          'B. Mô hình phát triển tăng dần',
          'Đáp án: B',
          '',
          `Câu 2. Hoạt động nào thuộc kỹ nghệ yêu cầu? (${tag})`,
          'A) Phỏng vấn người dùng',
          'B) Viết kiểm thử đơn vị',
          'C) Thẩm định yêu cầu',
          'Đáp án: A, E',
        ].join('\n'),
      );
    await page.getByRole('button', { name: 'Tách câu và xem trước' }).click();

    // The wrong line is tinted on the left, with its message; "Tạo đề" stays off.
    await expect(page.getByRole('heading', { level: 1, name: 'Xem trước bản nháp' })).toBeVisible();
    await expect(page.getByText('1 câu hợp lệ · 1 câu lỗi')).toBeVisible();
    const original = page.getByRole('region', { name: 'Văn bản gốc' });
    await expect(original.getByRole('listitem').nth(9)).toContainText(
      'Đáp án E không có trong các lựa chọn.',
    );
    await expect(page.getByRole('button', { name: 'Tạo đề' })).toBeDisabled();

    // The teacher fixes question 2 on its card.
    const card = page.getByRole('listitem', { name: 'Câu 2' });
    await card.getByRole('button', { name: 'Sửa' }).click();
    const form = card.getByRole('form', { name: 'Sửa câu hỏi' });
    await form.getByLabel('Loại câu').selectOption('nhieu_dap_an');
    await form.getByLabel('Lựa chọn 1 là đáp án đúng').check();
    await form.getByLabel('Lựa chọn 3 là đáp án đúng').check();
    await form.getByRole('button', { name: 'Xong' }).click();
    await expect(page.getByText('2 câu hợp lệ · 0 câu lỗi')).toBeVisible();

    await page.getByLabel('Tên đề').fill(`Đề nhập (${tag})`);
    await page.getByRole('button', { name: 'Tạo đề' }).click();
    await expect(page.getByText(/Đã tạo đề với 2 câu/)).toBeVisible();

    await page.getByRole('link', { name: 'Lên lịch ca thi' }).click();
    const schedule = page.getByRole('form', { name: 'Lên lịch ca thi' });
    await expect(schedule.getByLabel('Đề thi')).toHaveValue(/.+/);
    await expect(schedule.getByLabel('Đề thi').locator('option:checked')).toHaveText(
      new RegExp(`Đề nhập \\(${tag}\\)`),
    );
    await expect(schedule.getByLabel(`Lớp nhập đề (${tag})`, { exact: false })).toBeVisible();
  });

  test('trang nhập đề và bản xem trước dùng được ở 360 px', async ({ page }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()}`;
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    await page.goto('/gv/nhap-de');
    await expect(page.getByLabel('Nội dung đề')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/nhap-de');

    const draft = await page.request.post('/api/imports/text', {
      data: { subjectId: SUBJECT, text: `X (${tag})?\nA. Một\nB. Hai\nĐáp án: C` },
    });
    expect(draft.status()).toBe(201);
    await page.goto(`/gv/nhap-de/${((await draft.json()) as { id: string }).id}`);
    await expect(page.getByText('0 câu hợp lệ · 1 câu lỗi')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/nhap-de/:id');
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    expect(serious, 'axe ở bản xem trước').toEqual([]);
  });

  test('nhờ AI chuẩn hóa văn bản sai mẫu (MockProvider) rồi tạo đề', async ({ page }, testInfo) => {
    const tag = `${testInfo.project.name} ${Date.now()}`;
    await signInAs(page, TEACHER);
    await page.goto('/gv/nhap-de');
    await page.getByLabel('Môn học').selectOption(SUBJECT);
    await page
      .getByLabel('Nội dung đề')
      .fill(
        [
          `Câu 1. Mô hình nào lặp lại qua nhiều vòng? (${tag})`,
          'a/ Mô hình thác nước',
          'b/ Mô hình xoắn ốc',
          'Đáp án đúng là B',
        ].join('\n'),
      );
    await page.getByRole('button', { name: 'Tách câu và xem trước' }).click();
    await expect(page.getByText('0 câu hợp lệ · 1 câu lỗi')).toBeVisible();

    await page.getByRole('button', { name: 'Nhờ AI chuẩn hóa' }).click();
    await expect(page.getByText('1 câu hợp lệ · 0 câu lỗi')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Văn bản gốc' })).toContainText(
      'A. Mô hình thác nước',
    );

    await page.getByLabel('Tên đề').fill(`Đề chuẩn hóa (${tag})`);
    await page.getByRole('button', { name: 'Tạo đề' }).click();
    await expect(page.getByText(/Đã tạo đề với 1 câu/)).toBeVisible();
  });
});
