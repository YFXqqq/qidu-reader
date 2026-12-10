import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 45000,
  expect: { timeout: 8000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL: process.env.QIDU_TEST_URL || 'http://localhost:5174', channel: 'msedge', headless: true, trace: 'retain-on-failure', viewport: { width: 1440, height: 1080 } },
});
