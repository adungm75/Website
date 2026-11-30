import { expect, test } from '@playwright/test';
import { ONE_QUESTION, setUp } from './exam-setup';

test.describe('Bản 5: AI camera', () => {
  test('US-38: H3 kiểm tra camera bằng AI tải từ chính trang; không thấy mặt quá 3 giây thành vi phạm 01', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Camera giả chỉ có trên Chrome máy tính');
    test.setTimeout(120_000);
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION);
    const page = learners[0]!;
    const session = await schedule('Camera', {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: { proctoring: { camera: 'bat_buoc_may_tinh', fullscreen: false } },
    });
    const elsewhere: string[] = [];
    const site = new URL(testInfo.project.use.baseURL!).host;
    const models: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http') && url.host !== site) elsewhere.push(request.url());
      if (url.pathname.startsWith('/models/')) models.push(url.pathname);
    });

    // H3 (criterion 3): a preview, and the AI's reading of the fake camera, which shows no face.
    await page.goto(`/ca-thi/${session.id}/chuan-bi`);
    const check = page.getByRole('region', { name: 'Kiểm tra camera' });
    await expect(check.getByRole('status')).toHaveText('Không thấy khuôn mặt', { timeout: 60_000 });
    await expect(check.getByLabel('Hình từ camera')).toBeVisible();
    await page.getByRole('button', { name: 'Vào thi' }).click();
    await expect(page).toHaveURL(/\/lam-bai\/[^/]+$/);

    // H4 (criterion 1): no face for more than 3 seconds is reported, and counted by the server.
    const card = page.getByRole('region', { name: 'Camera' });
    await expect(card.getByRole('status')).toHaveText('Không thấy khuôn mặt', { timeout: 60_000 });
    await expect(page.getByText(/Đây là nhắc nhở 1\/3/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('warning-chip')).toHaveText('Cảnh báo 1/3');

    // The page keeps answering while the AI runs (criterion 2).
    await page.getByRole('radio', { name: /Đúng/ }).check();
    await expect(page.getByRole('radio', { name: /Đúng/ })).toBeChecked();

    // Criterion 4: the models and the runtime came from this site, no CDN.
    expect(models).toEqual(
      expect.arrayContaining([
        '/models/wasm/vision_wasm_module_internal.wasm',
        '/models/blaze_face_short_range.tflite',
        '/models/face_landmarker.task',
      ]),
    );
    expect(elsewhere).toEqual([]);
  });
});
