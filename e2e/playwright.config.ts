import { defineConfig, devices } from '@playwright/test';
import { env } from './support/env';

/**
 * T-31: 5 kịch bản E2E của doc 08 mục 5, chạy trên stack Docker Compose đã seed.
 * Chạy tuần tự (1 worker): các kịch bản dùng chung seed data và tài khoản seller.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }], ['github']]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: env.baseUrl,
    locale: 'vi-VN',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // NFR-13. Chỉ bật khi `E2E_ALL_BROWSERS=1` để `npm test` không đòi cài thêm trình duyệt.
    // Firefox không giả lập được thiết bị di động nên bỏ E2E-09.
    ...(process.env.E2E_ALL_BROWSERS
      ? [
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
            testIgnore: /e2e-09/,
          },
          {
            name: 'msedge',
            use: { ...devices['Desktop Edge'], channel: 'msedge' },
          },
        ]
      : []),
  ],
});
