import { expect, test, type Page } from '@playwright/test';
import { ONE_QUESTION, setUp, startFromPrepare } from './exam-setup';

/** Makes the exam page hidden for a moment, as a switched tab does. */
async function leaveThePage(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test.describe('Bản 4: giám sát trình duyệt', () => {
  test('kịch bản 6: rời trang 4 lần cách nhau hơn 3 giây → nhắc nhở, hộp vàng, hộp đỏ, bài dừng', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Chờ giờ thật, chỉ chạy trên máy tính');
    test.setTimeout(60_000);
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const page = learners[0]!;
    const session = await schedule('Giám sát', {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: { proctoring: { fullscreen: false } },
    });
    await startFromPrepare(page, session.id);
    const chip = page.getByTestId('warning-chip');
    await expect(chip).toHaveText('Cảnh báo 0/3');

    // 1: a toast, the chip moves to 1/3.
    await leaveThePage(page);
    await expect(page.getByText(/Đây là nhắc nhở 1\/3/)).toBeVisible();
    await expect(chip).toHaveText('Cảnh báo 1/3');

    // 2: a yellow dialog until "Đã hiểu".
    await page.waitForTimeout(3_500);
    await leaveThePage(page);
    const warning = page.getByRole('alertdialog');
    await expect(warning).toHaveAttribute('data-level', '2');
    await warning.getByRole('button', { name: 'Đã hiểu' }).click();
    await expect(chip).toHaveText('Cảnh báo 2/3');

    // 3: the red box, the exam goes on.
    await page.waitForTimeout(3_500);
    await leaveThePage(page);
    const red = page.getByRole('alertdialog', { name: 'Lần vi phạm tiếp theo sẽ dừng bài' });
    await expect(red).toBeVisible();
    await red.getByRole('button', { name: 'Tôi đã hiểu, làm bài tiếp' }).click();
    await expect(page.getByRole('timer')).toBeVisible();

    // An answer just before the 4th: it is sent with the event, so it is in the graded work.
    await page.getByRole('radio', { name: /Đúng/ }).check();
    await page.waitForTimeout(3_500);

    // 4: the attempt is stopped and the page says so, with every violation.
    await leaveThePage(page);
    await expect(page.getByRole('heading', { name: 'Bài thi đã dừng' })).toBeVisible();
    await expect(page.getByText('1/1')).toBeVisible();
    const list = page.getByRole('list', { name: 'Các lần vi phạm' });
    await expect(list.getByRole('listitem')).toHaveCount(4);

    // Opened again, it is still stopped.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Bài thi đã dừng' })).toBeVisible();
  });

  test('G8: người dạy thấy vi phạm mới trong dưới 2 giây, không cần tải lại (US-34)', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Trang giám sát trên máy tính');
    const { teacher, learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const page = learners[0]!;
    const session = await schedule('Giám sát trực tiếp', {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: { proctoring: { fullscreen: false } },
    });
    await teacher.goto(`/gv/ca-thi/${session.id}/giam-sat`);
    await expect(teacher.getByRole('heading', { name: session.title })).toBeVisible();
    await expect(
      teacher.getByRole('list', { name: 'Người học' }).getByText('Chưa vào'),
    ).toBeVisible();

    await startFromPrepare(page, session.id);
    await leaveThePage(page);
    const card = teacher.getByRole('list', { name: 'Người học' }).getByRole('button').first();
    await expect(card.getByText('Nhắc nhở 1/3')).toBeVisible({ timeout: 2_000 });
    await expect(
      teacher.getByRole('list', { name: 'Sự kiện mới' }).getByRole('listitem').first(),
    ).toContainText('chuyển sang tab khác, chuyển sang nhắc nhở 1/3');
  });

  test('kịch bản 7: người dạy gỡ một vi phạm, mở lại bài bị dừng và cộng 5 phút (US-36)', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Chờ giờ thật, chỉ chạy trên máy tính');
    test.setTimeout(60_000);
    const { teacher, learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const page = learners[0]!;
    const session = await schedule('Xử lý vi phạm', {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: { proctoring: { fullscreen: false } },
    });
    await startFromPrepare(page, session.id);
    for (let index = 0; index < 4; index++) {
      if (index > 0) await page.waitForTimeout(3_500);
      await leaveThePage(page);
      const dialog = page.getByRole('alertdialog');
      if (index === 1) await dialog.getByRole('button', { name: 'Đã hiểu' }).click();
      if (index === 2)
        await dialog.getByRole('button', { name: 'Tôi đã hiểu, làm bài tiếp' }).click();
    }
    await expect(page.getByRole('heading', { name: 'Bài thi đã dừng' })).toBeVisible();

    await teacher.goto(`/gv/ca-thi/${session.id}/giam-sat`);
    const card = teacher.getByRole('list', { name: 'Người học' }).getByRole('button').first();
    await expect(card.getByText('Bị dừng · 4 vi phạm')).toBeVisible();
    await card.click();
    const log = teacher.getByRole('list', { name: 'Nhật ký vi phạm' });
    await log.getByRole('button', { name: /^Gỡ/ }).first().click();
    await teacher.getByRole('alertdialog').getByRole('button', { name: 'Gỡ vi phạm' }).click();
    await expect(log.getByText(/^Đã gỡ/)).toBeVisible();

    await teacher.getByRole('button', { name: 'Mở lại bài' }).click();
    const reopen = teacher.getByRole('alertdialog');
    await reopen.getByLabel('Cộng thêm (phút)').fill('5');
    await reopen.getByRole('button', { name: 'Mở lại bài' }).click();

    // The learner is back in the exam without reloading, with two warnings left on the count.
    await expect(page.getByRole('timer')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('warning-chip')).toHaveText('Cảnh báo 2/3');
  });
});
