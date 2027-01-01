'use strict';

const { defineConfig } = require('@playwright/test');

const baseURL = process.env.BASE_URL_DEMO || 'https://demo.playwright.dev/todomvc/'; // qa-allow: no-hardcoded-url - official Playwright demo fallback

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : 1,
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  reporter: [['list']],
  use: {
    baseURL,
    headless: true,
    channel: process.env.PW_CHANNEL || undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
