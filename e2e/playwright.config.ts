import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { API_PORT, API_URL, DATABASE_URL, WEB_PORT, WEB_URL } from './env';

const isCI = Boolean(process.env.CI);

/**
 * The fake camera of Desktop Chrome (US-38): one plain grey frame, played over and over, so the
 * camera's AI surely sees no face (Chrome's own test pattern is sometimes taken for one).
 */
function greyCamera(): string {
  const file = path.join(os.tmpdir(), 'e2e-grey-camera.y4m');
  const [width, height] = [320, 240];
  const header = `YUV4MPEG2 W${width} H${height} F5:1 Ip A1:1 C420jpeg
FRAME
`;
  const frame = Buffer.alloc((width * height * 3) / 2, 128);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(header, 'ascii'), frame]));
  return file;
}

// Playwright's WebKit build is unsigned, so Windows Smart App Control refuses to start it.
// On such a machine set E2E_WEBKIT=off: the iPhone profile then runs on Chromium with the same
// viewport, touch input and user agent. CI (Linux) always runs the real WebKit.
const iPhoneBrowser = process.env.E2E_WEBKIT === 'off' ? { browserName: 'chromium' as const } : {};

/**
 * End-to-end tests (section 12.1) on a desktop browser and two emulated phones.
 * MySQL must be up (docker compose up -d db, or dev.cmd on Windows without Docker); Mailpit is
 * optional (tests that read a mailed code are skipped without it).
 * Starting the API first resets and seeds the `_e2e` database.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'Desktop Chrome',
      use: {
        ...devices['Desktop Chrome'],
        // A fake camera that needs no permission prompt (US-38), showing no face.
        launchOptions: {
          args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            `--use-file-for-fake-video-capture=${greyCamera()}`,
          ],
        },
      },
    },
    { name: 'iPhone 13', use: { ...devices['iPhone 13'], ...iPhoneBrowser } },
    { name: 'Pixel 7', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      // No watch mode: a restart in the middle of a run looks like a crash and hides its cause.
      command: 'npm run db:e2e -w @app/server && npm run serve -w @app/server',
      cwd: '..',
      url: `${API_URL}/api/health`,
      // Never an already running server: every run starts from a freshly seeded database.
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        APP_URL: WEB_URL,
        DATABASE_URL,
        E2E_DATABASE_URL: DATABASE_URL,
        ADMIN_EMAIL: 'admin@demo.local',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1025',
        LOG_LEVEL: 'warn',
        // Whatever keys a developer keeps in .env, the tests run without external sign-in.
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: '',
        MICROSOFT_CLIENT_ID: '',
        MICROSOFT_CLIENT_SECRET: '',
        MICROSOFT_TENANT_ID: '',
      },
    },
    {
      command: `npm run dev -w @app/client -- --port ${WEB_PORT} --strictPort`,
      cwd: '..',
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { API_URL },
    },
  ],
});
