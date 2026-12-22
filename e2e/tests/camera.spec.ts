import { expect, test } from '@playwright/test';
import { ONE_QUESTION, SECOND_LEARNER, setUp } from './exam-setup';
import { LEARNER } from './support';

test.describe('Bản 5: AI camera', () => {
  test('US-38, US-39: H3 kiểm tra camera bằng AI tải từ chính trang; không thấy mặt quá 3 giây thành vi phạm 01 có ảnh bằng chứng', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'Desktop Chrome', 'Camera giả chỉ có trên Chrome máy tính');
    test.setTimeout(120_000);
    const { learners, schedule } = await setUp(browser, testInfo, ONE_QUESTION, [
      LEARNER,
      SECOND_LEARNER,
    ]);
    const page = learners[0]!;
    const session = await schedule('Camera', {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: {
        proctoring: { camera: 'bat_buoc_may_tinh', fullscreen: false, countedTypes: ['01', '11'] },
      },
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

    // US-39: a photo of that moment went with the violation; the learner opens it by its link.
    const attemptId = page.url().split('/').pop()!;
    let photoOf = '';
    await expect
      .poll(async () => {
        const list = (await (
          await page.request.get(`/api/attempts/${attemptId}/violations`)
        ).json()) as { violations: { id: string; hasEvidence: boolean }[] };
        photoOf = list.violations.find((row) => row.hasEvidence)?.id ?? '';
        return photoOf;
      })
      .not.toBe('');
    const link = (await (await page.request.get(`/api/evidence/${photoOf}`)).json()) as {
      url: string;
    };
    const photo = await page.request.get(link.url);
    expect(photo.status()).toBe(200);
    expect(photo.headers()['content-type']).toBe('image/jpeg');
    expect((await photo.body()).length).toBeLessThanOrEqual(100 * 1024);
    // Scenario 12: another learner of the same class may not ask for it.
    expect((await learners[1]!.request.get(`/api/evidence/${photoOf}`)).status()).toBe(403);

    // Criterion 4: the models and the runtime came from this site, no CDN.
    expect(models).toEqual(
      expect.arrayContaining([
        '/models/wasm/vision_wasm_module_internal.wasm',
        '/models/blaze_face_short_range.tflite',
        '/models/face_landmarker.task',
        '/models/efficientdet_lite0.tflite',
      ]),
    );
    expect(elsewhere).toEqual([]);
  });
});
