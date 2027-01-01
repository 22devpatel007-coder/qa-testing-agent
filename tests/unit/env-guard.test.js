'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateEnvironment, maskSecrets } = require('../../scripts/env-guard');

test('Unit 2 (positive): allows dev, stage, localhost, and demo writes', () => {
  assert.equal(evaluateEnvironment({ url: 'https://dev.myapp.io/login', env: 'dev', mode: 'write' }).allowed, true);
  assert.equal(evaluateEnvironment({ url: 'https://staging.myapp.io/signup', env: 'stage', mode: 'write' }).allowed, true);
  assert.equal(evaluateEnvironment({ url: 'http://localhost:3000', env: 'dev', mode: 'write' }).allowed, true);
  assert.equal(evaluateEnvironment({ url: 'http://127.0.0.1:5173', mode: 'write' }).allowed, true);
  assert.equal(evaluateEnvironment({ url: 'https://demo.playwright.dev/todomvc/', env: 'demo', mode: 'write' }).allowed, true);
});

test('Unit 2 (positive): allows read-only inspection on prod URL', () => {
  const res = evaluateEnvironment({ url: 'https://prod.myapp.io', env: 'prod', mode: 'read' });
  assert.equal(res.allowed, true);
  assert.equal(res.classification, 'prod');
});

test('Unit 2 (negative): blocks write on prod and unknown hosts by default', () => {
  const prodRes = evaluateEnvironment({ url: 'https://prod.myapp.io/signup', env: 'prod', mode: 'write' });
  assert.equal(prodRes.allowed, false);
  assert.equal(prodRes.classification, 'prod');

  const hostProdRes = evaluateEnvironment({ url: 'https://production.company.com', mode: 'write' });
  assert.equal(hostProdRes.allowed, false);

  const unknownRes = evaluateEnvironment({ url: 'https://randomsite.io/form', mode: 'write' });
  assert.equal(unknownRes.allowed, false);
  assert.equal(unknownRes.classification, 'unknown');
});

test('Unit 2 (negative): blocks invalid URLs, bad protocols, embedded creds, and invalid mode', () => {
  assert.equal(evaluateEnvironment({ url: '', mode: 'read' }).allowed, false);
  assert.equal(evaluateEnvironment({ url: 'not-a-url', mode: 'read' }).allowed, false);
  assert.equal(evaluateEnvironment({ url: 'file:///etc/passwd', mode: 'read' }).allowed, false);
  assert.equal(evaluateEnvironment({ url: 'javascript:alert(1)', mode: 'read' }).allowed, false);
  assert.equal(evaluateEnvironment({ url: 'https://user:pass@dev.example.com', mode: 'read' }).allowed, false);
  assert.equal(evaluateEnvironment({ url: 'http://localhost:3000', mode: 'delete' }).allowed, false);
});

test('Unit 2 (edge): requires BOTH --allow-prod and --confirm-prod for prod writes', () => {
  assert.equal(evaluateEnvironment({ url: 'https://myapp.io', env: 'PROD', mode: 'write', allowProd: true }).allowed, false);
  assert.equal(evaluateEnvironment({ url: 'https://myapp.io', env: 'PROD', mode: 'write', confirmProd: true }).allowed, false);
  const both = evaluateEnvironment({ url: 'https://myapp.io', env: 'PROD', mode: 'write', allowProd: true, confirmProd: true });
  assert.equal(both.allowed, true);
  assert.ok(both.warnings.length > 0);
});

test('Unit 2 (edge): IPv6 loopback allowed and query secrets redacted', () => {
  assert.equal(evaluateEnvironment({ url: 'http://[::1]:8080/app', mode: 'write' }).allowed, true);
  const res = evaluateEnvironment({ url: 'https://dev.myapp.io/callback?token=supersecret123&ok=1', env: 'dev', mode: 'read' });
  assert.equal(res.allowed, true);
  assert.ok(!res.safeUrl.includes('supersecret123'));
  assert.ok(res.safeUrl.includes('***REDACTED***'));
  assert.equal(maskSecrets('pw=myPass99', ['myPass99']), 'pw=***REDACTED***');
});

test('Unit 2 (edge): hostname "reproduce.dev" is not falsely flagged as prod', () => {
  const res = evaluateEnvironment({ url: 'https://reproduce.dev/app', env: 'dev', mode: 'write' });
  assert.equal(res.allowed, true);
  assert.notEqual(res.classification, 'prod');
});
