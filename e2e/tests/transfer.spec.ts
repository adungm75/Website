import { test, expect, devices } from '@playwright/test';
import { setUp, ONE_QUESTION, startFromPrepare } from './exam-setup';
import { signInAs, LEARNER } from './support';

test('chuyển phiên máy tính và điện thoại, khóa phiên cũ và giám sát phiên mới', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'Desktop Chrome', 'Chạy cả hai thiết bị trong cùng kịch bản');
  const { learners, schedule } = await setUp(browser, info, ONE_QUESTION);
  const desktop = learners[0]!;
  const session = await schedule('Chuyển phiên', {
    openIn: -10,
    closeIn: 900,
    durationMinutes: 10,
    config: { proctoring: { enabled: true, camera: 'tat', fullscreen: false } },
  });
  await startFromPrepare(desktop, session.id);
  const mobile = await browser.newPage({ ...devices['Pixel 7'] });
  await signInAs(mobile, LEARNER);
  for (const [next, old] of [
    [mobile, desktop],
    [desktop, mobile],
  ] as const) {
    await next.goto('/ca-thi/' + session.id + '/chuan-bi');
    await next.getByRole('button', { name: 'Làm tiếp' }).click();
    await expect(next.getByRole('timer')).toBeVisible();
    await expect(old.getByText('Phiên làm bài đã kết thúc')).toBeVisible();
    await expect(old.getByRole('radio')).toHaveCount(0);
  }
  await desktop.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'PrintScreen' })),
  );
  await expect(desktop.getByTestId('warning-chip')).toHaveText('Cảnh báo 1/3');
});

test('toàn màn hình che đề khi vào thi và sau khi thoát', async ({ browser }, info) => {
  test.skip(
    info.project.name === 'iPhone 13',
    'iPhone cần kiểm tra trực tiếp khả năng toàn màn hình',
  );
  const { learners, schedule } = await setUp(browser, info, ONE_QUESTION);
  const page = learners[0]!;
  const session = await schedule('Toàn màn hình', {
    openIn: -10,
    closeIn: 900,
    durationMinutes: 10,
    config: { proctoring: { enabled: true, camera: 'tat', fullscreen: true } },
  });
  await startFromPrepare(page, session.id);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.getByRole('button', { name: 'Vào toàn màn hình' }).click();
  await expect(page.getByRole('radio', { name: /Đúng/ })).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByRole('button', { name: 'Vào lại toàn màn hình' })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByTestId('warning-chip')).toHaveText('Cảnh báo 1/3');
});

test('thu nhỏ cửa sổ Android che đề và chỉ ghi một lần', async ({ browser }, info) => {
  test.skip(info.project.name !== 'Pixel 7', 'Mô phỏng thay đổi kích thước trên Android');
  const { learners, schedule } = await setUp(browser, info, ONE_QUESTION);
  const page = learners[0]!;
  const session = await schedule('Cửa sổ nổi', {
    openIn: -10,
    closeIn: 900,
    durationMinutes: 10,
    config: { proctoring: { enabled: true, camera: 'tat', fullscreen: false } },
  });
  await startFromPrepare(page, session.id);
  await page.evaluate(() => {
    Object.defineProperty(window, 'outerWidth', {
      configurable: true,
      value: Math.round(screen.width * 0.65),
    });
    window.dispatchEvent(new Event('resize'));
  });
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByTestId('warning-chip')).toHaveText('Cảnh báo 1/3');
  await page.evaluate(() => {
    Object.defineProperty(window, 'outerWidth', { configurable: true, value: screen.width });
    window.dispatchEvent(new Event('resize'));
  });
  await expect(page.getByRole('radio', { name: /Đúng/ })).toBeVisible();
  await expect(page.getByTestId('warning-chip')).toHaveText('Cảnh báo 1/3');
});
