import { expect, type Page, type TestInfo } from '@playwright/test';
import { WEB_URL } from '../env';

/** Password of every seeded account (packages/shared/src/demo.ts). */
export const DEMO_PASSWORD = 'Demo@1234';

export const ADMIN = 'admin@demo.local';
export const TEACHER = 'giangvien@demo.local';
/** A learner no test changes: safe to share between tests that run at the same time. */
export const LEARNER = 'sv01@demo.local';

const PROJECTS = ['Desktop Chrome', 'iPhone 13', 'Pixel 7'];

/**
 * The three browser projects run at the same time against one database. A test that changes
 * an account takes its own from a group of three, one per project: `sv${first + index}`.
 */
export function ownLearner(testInfo: TestInfo, first: number): string {
  const index = PROJECTS.indexOf(testInfo.project.name);
  if (index < 0) throw new Error(`Unknown project: ${testInfo.project.name}`);
  return `sv${String(first + index).padStart(2, '0')}@demo.local`;
}

/** Signs in through the API; the browser context of `page` receives the session cookie. */
export async function signInAs(page: Page, email: string): Promise<void> {
  const response = await page.request.post('/api/auth/sign-in/email', {
    data: { email, password: DEMO_PASSWORD },
    // The sign-in endpoints check the origin of the page, as for a real browser request.
    headers: { Origin: WEB_URL },
  });
  expect(response.status(), `đăng nhập ${email}`).toBe(200);
}

/** Signs in the way a person does, through the form on /dang-nhap. */
export async function signInWithForm(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.getByLabel('Email hoặc số điện thoại').fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

export async function expectNoHorizontalOverflow(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `tràn ngang ở ${where}`).toBeLessThanOrEqual(0);
}

const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:8025';

/** True when the Mailpit inbox of the development setup can be read. */
export async function mailpitIsUp(): Promise<boolean> {
  try {
    return (await fetch(`${MAILPIT_URL}/api/v1/info`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

/** Waits for the newest e-mail to `address` in Mailpit and returns the 6-digit code in it. */
export async function mailedCode(address: string): Promise<string> {
  return mailed(address, /\b\d{6}\b/);
}

/** Waits for the newest e-mail to `address` in Mailpit and returns what `pattern` finds in it. */
export async function mailed(address: string, pattern: RegExp): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(
      async () => {
        const search = await fetch(
          `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
        );
        const { messages } = (await search.json()) as { messages: { ID: string }[] };
        if (messages.length === 0) return undefined;
        const message = await fetch(`${MAILPIT_URL}/api/v1/message/${messages[0]!.ID}`);
        const { Text } = (await message.json()) as { Text: string };
        code = Text.match(pattern)?.[0];
        return code;
      },
      { message: `thư gửi tới ${address}`, timeout: 15_000 },
    )
    .toBeTruthy();
  return code!;
}
