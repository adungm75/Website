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
