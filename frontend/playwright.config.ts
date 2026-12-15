import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: process.env.SEARCH_TEST_URL ?? 'http://127.0.0.1:5173',
    ...(process.env.SEARCH_TEST_CHANNEL ? { channel: process.env.SEARCH_TEST_CHANNEL } : {}),
  },
  webServer: process.env.SEARCH_TEST_URL ? undefined : {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'desktop-1366', use: { viewport: { width: 1366, height: 768 } } },
    { name: 'desktop-1920', use: { viewport: { width: 1920, height: 1080 } } },
    { name: 'mobile-390', use: { viewport: { width: 390, height: 844 }, testIdAttribute: 'data-testid' } },
  ],
})
