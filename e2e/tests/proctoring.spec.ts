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
});
