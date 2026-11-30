import { expect, test, type Browser, type TestInfo } from '@playwright/test';
import { WEB_URL } from '../env';
import { ok, ONE_QUESTION, setUp } from './exam-setup';
import { mailedCode, mailpitIsUp } from './support';

/** A new learner who has never agreed to anything: every demo account is taken by other tests. */
async function newLearner(browser: Browser, testInfo: TestInfo) {
  const page = await (await browser.newContext(testInfo.project.use)).newPage();
  const email = `dong-y-${testInfo.project.name.replace(/\W/g, '').toLowerCase()}-${Date.now()}@example.com`;
  await ok(
    await page.request.post('/api/auth/sign-up/email', {
      data: { name: 'Người Học Mới', email, password: 'Matkhau@e2e123' },
      // The sign-up endpoints check the origin of the page, as for a real browser request.
      headers: { Origin: WEB_URL },
    }),
    200,
  );
  await ok(
    await page.request.post('/api/auth/email-otp/verify-email', {
      data: { email, otp: await mailedCode(email) },
      headers: { Origin: WEB_URL },
    }),
    200,
  );
  return page;
}

test.describe('Bản 5: đồng ý giám sát', () => {
  test('US-40: chưa đồng ý thì phải đọc nội dung; từ chối thì không vào được; đồng ý rồi vào thi; rút lại ở Tài khoản', async ({
    browser,
  }, testInfo) => {
    test.skip(!(await mailpitIsUp()), 'Cần Mailpit để tạo người học mới (dev.cmd services)');
    test.setTimeout(90_000);
    const page = await newLearner(browser, testInfo);
    const { schedule } = await setUp(browser, testInfo, ONE_QUESTION, [], { signedIn: [page] });
    const session = await schedule('Đồng ý', {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: { proctoring: { camera: 'tuy_chon', fullscreen: false } },
    });

    // Criterion 1: the text, and no start before agreeing.
    await page.goto(`/ca-thi/${session.id}/chuan-bi`);
    const consent = page.getByRole('region', { name: 'Đồng ý giám sát' });
    await expect(consent).toContainText('Thời hạn lưu');
    await expect(consent).toContainText('MediaPipe');
    await expect(page.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
    expect(
      (await page.request.post(`/api/sessions/${session.id}/start`, { data: {} })).status(),
    ).toBe(409);

    // Criterion 2: refusing says to contact the teacher.
    await consent.getByRole('button', { name: 'Không đồng ý' }).click();
    await expect(consent).toContainText('Hãy liên hệ');
    await expect(page.getByRole('button', { name: 'Vào thi' })).toBeDisabled();

    // Agreeing opens the way in.
    await consent.getByRole('button', { name: 'Đọc lại và đồng ý' }).click();
    await consent.getByRole('button', { name: 'Tôi đồng ý' }).click();
    await expect(page.getByRole('button', { name: 'Vào thi' })).toBeEnabled();

    // Criterion 3: withdrawn on C2, then the next exam says the camera is off.
    await page.goto('/tai-khoan');
    const panel = page.getByRole('region', { name: 'Đồng ý giám sát' });
    await expect(panel.getByRole('status')).toContainText('Bạn đã đồng ý lúc');
    await panel.getByRole('button', { name: 'Rút lại đồng ý' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Rút lại' }).click();
    await expect(panel.getByRole('status')).toContainText('Bạn đã rút lại đồng ý lúc');
    await page.goto(`/ca-thi/${session.id}/chuan-bi`);
    await expect(page.getByText(/Bạn đã rút lại đồng ý dùng camera/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Vào thi' })).toBeEnabled();
  });
});
