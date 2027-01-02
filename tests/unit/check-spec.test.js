'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkSpecContent } = require('../../scripts/check-spec');

test('Unit 1 (positive): clean POM spec passes all checks', () => {
  const code = `
    const { test, expect } = require('@playwright/test');
    const { LoginPage } = require('../pages/LoginPage');

    test('valid login @smoke', async ({ page }) => {
      const loginPage = new LoginPage(page);
      await page.goto(process.env.BASE_URL_DEV);
      await loginPage.signIn(process.env.APP_USERNAME, process.env.APP_PASSWORD);
      await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    });
  `;
  const res = checkSpecContent(code, 'tests/auth/login.spec.js');
  assert.equal(res.ok, true);
  assert.equal(res.violations.length, 0);
});

test('Unit 1 (positive): Page Object file does not require expect()', () => {
  const pom = `
    class LoginPage {
      constructor(page) {
        this.page = page;
        this.emailInput = page.getByLabel('Email');
        this.submitBtn = page.getByRole('button', { name: 'Sign in' });
      }
      async signIn(email, password) {
        await this.emailInput.fill(email);
        await this.page.getByLabel('Password').fill(password);
        await this.submitBtn.click();
      }
    }
    module.exports = { LoginPage };
  `;
  const res = checkSpecContent(pom, 'pages/LoginPage.js');
  assert.equal(res.ok, true);
});

test('Unit 1 (negative): catches waitForTimeout, test.only, test.skip, test.fixme, xpath, brittle CSS', () => {
  const bad = `
    const { test, expect } = require('@playwright/test');
    test.only('bad test', async ({ page }) => {
      await page.waitForTimeout(2000);
      await page.locator('//div[@id="app"]/span').click();
      await page.locator('body > div > span:nth-child(2)').click();
      await expect(page.getByRole('button')).toBeVisible();
    });
    test.skip('skipped', async () => {});
    test.fixme('fixme', async () => {});
  `;
  const res = checkSpecContent(bad, 'tests/bad.spec.js');
  assert.equal(res.ok, false);
  const rules = new Set(res.violations.map((v) => v.rule));
  assert.ok(rules.has('no-test-only'));
  assert.ok(rules.has('no-wait-for-timeout'));
  assert.ok(rules.has('no-xpath'));
  assert.ok(rules.has('no-brittle-css'));
  assert.ok(rules.has('no-test-skip'));
  assert.ok(rules.has('no-test-fixme'));
});

test('Unit 1 (negative): catches hardcoded secret, email, URL, and missing assertion', () => {
  const bad = `
    const { test } = require('@playwright/test');
    test('leaks', async ({ page }) => {
      const password = 'SuperSecretPassword123!';
      await page.goto('https://real-company-app.io/login');
      await page.getByLabel('Email').fill('founder@realcompany.io');
      await page.getByLabel('Password').fill(password);
    });
  `;
  const res = checkSpecContent(bad, 'tests/leaks.spec.js');
  assert.equal(res.ok, false);
  const rules = new Set(res.violations.map((v) => v.rule));
  assert.ok(rules.has('no-hardcoded-secret'));
  assert.ok(rules.has('no-hardcoded-url'));
  assert.ok(rules.has('no-hardcoded-email'));
  assert.ok(rules.has('missing-assertion'));
});

test('Unit 1 (negative): catches empty file and empty test body', () => {
  assert.equal(checkSpecContent('   \n  ', 'tests/empty.spec.js').ok, false);
  const emptyTest = `
    const { test, expect } = require('@playwright/test');
    test('nothing here', async ({ page }) => {});
    test('real', async ({ page }) => { await expect(page).toHaveTitle(/x/); });
  `;
  const res = checkSpecContent(emptyTest, 'tests/empty-body.spec.js');
  assert.equal(res.ok, false);
  assert.ok(res.violations.some((v) => v.rule === 'no-empty-test'));
});

test('Unit 1 (edge): ignores rules mentioned only in comments and supports CRLF + allow comment', () => {
  const edge = [
    '// Never use waitForTimeout(5000) or https://prod.example.io',
    '/* test.only("ignored in block comment") */',
    "const { test, expect } = require('@playwright/test');",
    "test('edge check', async ({ page }) => {",
    "  await page.goto('http://localhost:3000/login');",
    "  await page.goto('https://demo.playwright.dev/todomvc/'); // qa-allow: no-hardcoded-url - official demo",
    "  await expect(page.getByRole('textbox')).toBeVisible();",
    '});',
  ].join('\r\n');
  const res = checkSpecContent(edge, 'tests/edge.spec.ts');
  assert.equal(res.ok, true);
});

test('Unit 1 (negative): catches test.slow, force click, empty catch, and swallowed expect', () => {
  const bad = `
    const { test, expect } = require('@playwright/test');
    test('sneaky', async ({ page }) => {
      test.slow();
      await page.getByRole('button', { name: 'Save' }).click({ force: true });
      try {
        await expect(page.getByRole('status')).toHaveText('Saved');
      } catch (err) {}
    });
  `;
  const res = checkSpecContent(bad, 'tests/sneaky.spec.js');
  assert.equal(res.ok, false);
  const rules = new Set(res.violations.map((v) => v.rule));
  assert.ok(rules.has('no-test-slow'));
  assert.ok(rules.has('no-force-action'));
  assert.ok(rules.has('no-empty-catch'));
  assert.ok(rules.has('no-swallowed-expect'));
});
