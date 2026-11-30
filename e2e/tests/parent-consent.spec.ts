import { expect, test, type Browser, type TestInfo } from '@playwright/test';
import { WEB_URL } from '../env';
import { agreeToProctoring, ok, ONE_QUESTION, setUp } from './exam-setup';
import { mailed, mailedCode, mailpitIsUp } from './support';

/** A new learner of 14, who agreed to proctoring themselves. */
async function youngLearner(browser: Browser, testInfo: TestInfo) {
  const page = await (await browser.newContext(testInfo.project.use)).newPage();
  const email = `hs-${testInfo.project.name.replace(/\W/g, '').toLowerCase()}-${Date.now()}@example.com`;
  const headers = { Origin: WEB_URL };
  await ok(
    await page.request.post('/api/auth/sign-up/email', {
      data: { name: 'Học Sinh Nhỏ', email, password: 'Matkhau@e2e123' },
      headers,
    }),
    200,
  );
  await ok(
    await page.request.post('/api/auth/email-otp/verify-email', {
      data: { email, otp: await mailedCode(email) },
      headers,
    }),
    200,
  );
  const birth = new Date();
  birth.setFullYear(birth.getFullYear() - 14);
  await ok(
    await page.request.patch('/api/me', { data: { birthDate: birth.toISOString().slice(0, 10) } }),
    200,
  );
  await agreeToProctoring(page);
  return page;
}

test.describe('Bản 5: đồng ý của phụ huynh', () => {
  test('kịch bản 11: dưới 16 tuổi chưa có đồng ý của phụ huynh thì camera tắt; phụ huynh xác nhận qua thư thì ca sau camera bật', async ({
    browser,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Chrome',
      'Một lần là đủ: thư và G8 không theo thiết bị',
    );
    test.skip(!(await mailpitIsUp()), 'Cần Mailpit để đọc thư (dev.cmd services)');
    test.setTimeout(120_000);
    const learner = await youngLearner(browser, testInfo);
    const { teacher, schedule } = await setUp(browser, testInfo, ONE_QUESTION, [], {
      signedIn: [learner],
    });
    const times = {
      openIn: -5,
      closeIn: 600,
      durationMinutes: 30,
      config: { proctoring: { camera: 'bat_buoc_may_tinh', fullscreen: false } },
    };
    const first = await schedule('Ca một', times);
    const second = await schedule('Ca hai', times);

    // Criterion 3: no parent yet, the exam goes on with the camera off.
    await learner.goto(`/ca-thi/${first.id}/chuan-bi`);
    const parent = learner.getByRole('region', { name: 'Đồng ý của phụ huynh' });
    await expect(parent).toContainText('không dùng camera');
    await expect(learner.getByRole('heading', { name: 'Kiểm tra camera' })).toHaveCount(0);
    await learner.getByRole('button', { name: 'Vào thi' }).click();
    await expect(learner).toHaveURL(/\/lam-bai\/[^/]+$/);
    await expect(learner.getByRole('heading', { name: 'Camera' })).toHaveCount(0);
    // G8 says the camera is off for this learner.
    await teacher.goto(`/gv/ca-thi/${first.id}/giam-sat`);
    await expect(teacher.getByText(/Camera tắt/)).toBeVisible({ timeout: 15_000 });

    // Criterion 1: the learner sends the parent a link.
    await learner.goto(`/ca-thi/${second.id}/chuan-bi`);
    const parentEmail = `phu-huynh-${Date.now()}@example.com`;
    await parent.getByLabel('Email của phụ huynh').fill(parentEmail);
    await parent.getByRole('button', { name: 'Gửi thư cho phụ huynh' }).click();
    await expect(parent.getByRole('status')).toContainText(`Đã gửi thư tới ${parentEmail}`);
    const link = await mailed(parentEmail, /https?:\/\/\S+\/dong-y\/[A-Za-z0-9_-]+/);

    // Criterion 2: the parent agrees, signed out.
    const parentPage = await (await browser.newContext()).newPage();
    await parentPage.goto(new URL(link).pathname);
    await expect(parentPage.getByText('Học Sinh Nhỏ')).toBeVisible();
    await parentPage.getByLabel('Họ và tên phụ huynh').fill('Nguyễn Thị Mai');
    await parentPage.getByRole('radio', { name: 'Mẹ' }).check();
    await parentPage.getByRole('button', { name: 'Tôi đồng ý' }).click();
    await expect(parentPage.getByText(/Cảm ơn phụ huynh/)).toBeVisible();

    // The next session checks the camera as for anyone.
    await learner.reload();
    await expect(learner.getByRole('heading', { name: 'Kiểm tra camera' })).toBeVisible();
    await expect(parent).toHaveCount(0);
  });
});
