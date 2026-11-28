import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow, signInAs, TEACHER } from './support';

const SUBJECT = 'seed-mon-cnpm';

/** Puts a one-answer question in the bank through the API, as the signed-in teacher. */
async function addQuestion(page: Page, stem: string, chapter: string, points = 1) {
  const response = await page.request.post('/api/questions', {
    data: {
      subjectId: SUBJECT,
      draft: {
        type: 'mot_dap_an',
        stem,
        options: [
          { id: 'a', text: 'Đúng' },
          { id: 'b', text: 'Sai' },
        ],
        correct: 'a',
        points,
        chapter,
      },
    },
  });
  expect(response.status(), `thêm câu ${stem}`).toBe(201);
}

test.describe('Bản 2: đề thi', () => {
  test('người dạy soạn đề từ ngân hàng, rút ngẫu nhiên, lưu điểm rồi nhân bản', async ({
    page,
  }, testInfo) => {
    // Every browser project runs at the same time: its own chapter keeps the draws apart.
    const tag = `${testInfo.project.name} ${Date.now()}`;
    const chapter = `Chương E2E ${tag}`;
    await signInAs(page, TEACHER);
    await addQuestion(page, `Câu chọn tay (${tag})`, chapter, 2);
    await addQuestion(page, `Câu rút một (${tag})`, chapter);
    await addQuestion(page, `Câu rút hai (${tag})`, chapter);

    await page.goto('/gv/de-thi');
    await page.getByRole('button', { name: 'Tạo đề' }).click();
    const create = page.getByRole('form', { name: 'Tạo đề thi' });
    await create.getByLabel('Tên đề').fill(`Giữa kì (${tag})`);
    await create.getByLabel('Môn học').selectOption(SUBJECT);
    await create.getByRole('button', { name: 'Tạo và soạn câu' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Giữa kì (${tag})` })).toBeVisible();

    // Chosen by hand from the bank.
    await page.getByLabel('Tìm câu trong ngân hàng').fill(`Câu chọn tay (${tag})`);
    await page.getByRole('button', { name: 'Tìm', exact: true }).click();
    await page.getByRole('button', { name: `Thêm vào đề: Câu chọn tay (${tag})` }).click();
    await expect(page.getByText('1 câu · Tổng 2 điểm')).toBeVisible();

    // Drawn at random: three asked, two left in the chapter.
    const draw = page.getByRole('form', { name: 'Rút ngẫu nhiên' });
    await draw.getByLabel('Chương').selectOption(chapter);
    await draw.getByLabel('Số câu').fill('3');
    await draw.getByRole('button', { name: 'Rút và thêm vào đề' }).click();
    await expect(draw.getByRole('alert')).toContainText('còn thiếu 1 câu');
    await draw.getByLabel('Số câu').fill('2');
    await draw.getByRole('button', { name: 'Rút và thêm vào đề' }).click();
    await expect(page.getByText('3 câu · Tổng 4 điểm')).toBeVisible();

    await page.getByLabel('Điểm câu 3').fill('1,5');
    await page.getByRole('button', { name: 'Lưu đề' }).click();
    await expect(page.getByText('3 câu · Tổng 4.5 điểm')).toBeVisible();
    await expect(page.getByText('Có thay đổi chưa lưu.')).toHaveCount(0);

    // Saved for real: the page shows the same after a reload.
    await page.reload();
    await expect(page.getByText('3 câu · Tổng 4.5 điểm')).toBeVisible();

    await page.getByRole('button', { name: 'Nhân bản' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: `Giữa kì (${tag}) (bản sao)` }),
    ).toBeVisible();
    await expect(page.getByText('3 câu · Tổng 4.5 điểm')).toBeVisible();
    await expect(page.getByText('Nháp', { exact: true })).toBeVisible();
  });

  test('trang soạn đề dùng được ở 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, TEACHER);
    const response = await page.request.post('/api/exams', {
      data: { subjectId: SUBJECT, title: 'Đề xem ở điện thoại' },
    });
    const exam = (await response.json()) as { id: string };
    await page.goto(`/gv/de-thi/${exam.id}`);
    await expect(page.getByRole('form', { name: 'Rút ngẫu nhiên' })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/de-thi/:id');
    await page.goto('/gv/de-thi');
    await expect(page.getByRole('heading', { level: 1, name: 'Đề thi' })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/gv/de-thi');

    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    expect(serious, 'axe ở danh sách đề').toEqual([]);
  });
});
