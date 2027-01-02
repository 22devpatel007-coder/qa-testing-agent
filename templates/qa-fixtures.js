'use strict';

const { test: base, expect } = require('@playwright/test');
const { createCleanupRegistry, createTestTag } = require('./cleanup-helper');

function parseListEnv(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function isIgnoredConsoleMessage(text, patterns) {
  return patterns.some((pattern) => {
    if (pattern instanceof RegExp) return pattern.test(text);
    return text.toLowerCase().includes(String(pattern).toLowerCase());
  });
}

function createRuntimeMonitor(page, options = {}) {
  const ignoreConsolePatterns = options.ignoreConsolePatterns || parseListEnv(process.env.QA_IGNORE_CONSOLE_PATTERNS);
  const ignoreHttpStatuses = new Set(
    (options.ignoreHttpStatuses || parseListEnv(process.env.QA_IGNORE_HTTP_STATUSES)).map((s) => Number(s))
  );
  const ignoreUrlPatterns = options.ignoreUrlPatterns || parseListEnv(process.env.QA_IGNORE_URL_PATTERNS);

  const consoleErrors = [];
  const pageErrors = [];
  const networkErrors = [];

  const onConsole = (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (isIgnoredConsoleMessage(text, ignoreConsolePatterns)) return;
    consoleErrors.push(text);
  };

  const onPageError = (err) => {
    const text = err && err.message ? err.message : String(err);
    if (isIgnoredConsoleMessage(text, ignoreConsolePatterns)) return;
    pageErrors.push(text);
  };

  const onResponse = (response) => {
    const status = response.status();
    if (status < 400) return;
    if (ignoreHttpStatuses.has(status)) return;
    const url = response.url();
    if (isIgnoredConsoleMessage(url, ignoreUrlPatterns)) return;
    networkErrors.push(`${status} ${response.request().method()} ${url}`);
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);

  return {
    consoleErrors,
    pageErrors,
    networkErrors,
    allErrors() {
      return [
        ...consoleErrors.map((e) => `console.error: ${e}`),
        ...pageErrors.map((e) => `pageerror: ${e}`),
        ...networkErrors.map((e) => `http-error: ${e}`),
      ];
    },
    detach() {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
      page.off('response', onResponse);
    },
  };
}

/**
 * Shared Playwright fixtures:
 * - qaMonitor: automatically records console errors, pageerror exceptions, and >=400 HTTP responses
 * - cleanup: LIFO async teardown registry for [AUTO-TEST] records created during a test
 *
 * Copy this file (and cleanup-helper.js) into your Playwright project's utils/ or fixtures/ folder.
 */
const test = base.extend({
  failOnRuntimeErrors: [process.env.QA_FAIL_ON_RUNTIME_ERRORS !== '0', { option: true }],
  ignoreConsolePatterns: [[], { option: true }],
  ignoreHttpStatuses: [[], { option: true }],
  ignoreUrlPatterns: [[], { option: true }],

  qaMonitor: [
    async ({ page, failOnRuntimeErrors, ignoreConsolePatterns, ignoreHttpStatuses, ignoreUrlPatterns }, use, testInfo) => {
      const monitor = createRuntimeMonitor(page, {
        ignoreConsolePatterns,
        ignoreHttpStatuses,
        ignoreUrlPatterns,
      });

      await use(monitor);
      monitor.detach();

      const errors = monitor.allErrors();
      if (errors.length > 0) {
        await testInfo.attach('qa-runtime-errors', {
          body: Buffer.from(JSON.stringify({
            consoleErrors: monitor.consoleErrors,
            pageErrors: monitor.pageErrors,
            networkErrors: monitor.networkErrors,
          }, null, 2)),
          contentType: 'application/json',
        });

        if (failOnRuntimeErrors) {
          expect(errors, `Unexpected browser/API errors during "${testInfo.title}":\n${errors.join('\n')}`).toEqual([]);
        }
      }
    },
    { auto: true },
  ],

  cleanup: async ({}, use, testInfo) => {
    const registry = createCleanupRegistry();
    await use(registry);
    const errors = await registry.runAll();
    if (errors.length > 0) {
      await testInfo.attach('qa-cleanup-errors', {
        body: Buffer.from(errors.join('\n')),
        contentType: 'text/plain',
      });
    }
  },
});

module.exports = { test, expect, createRuntimeMonitor, createTestTag };
