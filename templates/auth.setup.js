'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { test: setup, expect } = require('@playwright/test');

/**
 * Multi-role authentication setup template using Playwright storageState.
 *
 * Configure playwright.config.js with a setup project:
 *   { name: 'setup', testMatch: /.*\.setup\.js/ },
 *   { name: 'chromium', dependencies: ['setup'], use: { storageState: '.auth/user.json' } }
 *
 * Never commit .auth/*.json files (add .auth/ to .gitignore) and supply all values via .env.
 */
const AUTH_DIR = path.resolve(process.cwd(), '.auth');

const ROLE_CONFIGS = [
  {
    role: 'user',
    usernameEnv: 'APP_USERNAME',
    passwordEnv: 'APP_PASSWORD',
    stateFile: path.join(AUTH_DIR, 'user.json'),
  },
  {
    role: 'admin',
    usernameEnv: 'APP_ADMIN_USERNAME',
    passwordEnv: 'APP_ADMIN_PASSWORD',
    stateFile: path.join(AUTH_DIR, 'admin.json'),
  },
];

for (const cfg of ROLE_CONFIGS) {
  setup(`authenticate as ${cfg.role}`, async ({ page }) => {
    const baseUrl = process.env.BASE_URL_DEV || process.env.BASE_URL_STAGE || process.env.BASE_URL;
    const username = process.env[cfg.usernameEnv];
    const password = process.env[cfg.passwordEnv];

    if (!baseUrl) {
      throw new Error('Missing base URL env var (BASE_URL_DEV, BASE_URL_STAGE, or BASE_URL).');
    }
    if (!username || !password) {
      throw new Error(`Missing credentials env vars: ${cfg.usernameEnv} and ${cfg.passwordEnv}.`);
    }

    fs.mkdirSync(AUTH_DIR, { recursive: true });

    const loginPath = process.env.APP_LOGIN_PATH || '/login';
    await page.goto(new URL(loginPath, baseUrl).toString());

    await page.getByLabel(/email|username/i).fill(username);
    await page.getByLabel(/password/i).fill(password);
    await page.getByRole('button', { name: /sign in|log in|submit/i }).click();

    // Update this assertion to match a visible post-login indicator in your app
    await expect(page).not.toHaveURL(/\/login\b/i);

    await page.context().storageState({ path: cfg.stateFile });
  });
}
