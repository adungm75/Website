import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const isCI = Boolean(process.env.CI);

// Playwright's WebKit build is unsigned, so Windows Smart App Control refuses to start it.
// On such a machine set E2E_WEBKIT=off: the iPhone profile then runs on Chromium with the same
// viewport, touch input and user agent. CI (Linux) always runs the real WebKit.
const iPhoneBrowser = process.env.E2E_WEBKIT === 'off' ? { browserName: 'chromium' as const } : {};

/**
 * End-to-end tests (section 12.1) on a desktop browser and two emulated phones.
 * The API and the web app are started automatically unless they are already running;
 * MySQL must be up (docker compose up -d db, or dev.cmd on Windows without Docker).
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
    baseURL,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'Desktop Chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'iPhone 13', use: { ...devices['iPhone 13'], ...iPhoneBrowser } },
    { name: 'Pixel 7', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'npm run dev -w @app/server',
      cwd: '..',
      url: 'http://127.0.0.1:3000/api/health',
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
    {
      command: 'npm run dev -w @app/client',
      cwd: '..',
      url: baseURL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
  ],
});
