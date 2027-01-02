'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPlaywrightArgs, analyzePlaywrightReport } = require('../../scripts/check-flake');
const { createTestTag, createCleanupRegistry } = require('../../templates/cleanup-helper');

test('check-flake: builds Playwright command enforcing --repeat-each and --retries=0', () => {
  const args = buildPlaywrightArgs({ specPaths: ['tests/login.spec.js'], repeats: 3, project: 'chromium' });
  assert.deepEqual(args, [
    'playwright',
    'test',
    'tests/login.spec.js',
    '--repeat-each=3',
    '--retries=0',
    '--reporter=json',
    '--project=chromium',
  ]);
  assert.throws(() => buildPlaywrightArgs({ specPaths: ['a.spec.js'], repeats: 1 }));
});

test('check-flake: classifies stable, flaky, and consistently failing tests accurately', () => {
  const report = {
    suites: [
      {
        title: 'auth.spec.js',
        specs: [
          {
            title: 'stable test',
            tests: [
              {
                projectName: 'chromium',
                status: 'expected',
                results: [{ status: 'passed' }, { status: 'passed' }, { status: 'passed' }],
              },
            ],
          },
          {
            title: 'flaky test',
            tests: [
              {
                projectName: 'chromium',
                status: 'unexpected',
                results: [{ status: 'passed' }, { status: 'failed' }, { status: 'passed' }],
              },
            ],
          },
          {
            title: 'broken test',
            tests: [
              {
                projectName: 'chromium',
                status: 'unexpected',
                results: [{ status: 'failed' }, { status: 'failed' }, { status: 'failed' }],
              },
            ],
          },
        ],
      },
    ],
  };

  const res = analyzePlaywrightReport(report);
  assert.equal(res.ok, false);
  assert.equal(res.passed.length, 1);
  assert.equal(res.flaky.length, 1);
  assert.equal(res.failed.length, 1);
  assert.ok(res.flaky[0].title.includes('flaky test'));
});

test('check-flake: returns ok=true when every test passes every repeat', () => {
  const report = {
    suites: [
      {
        title: 'ok.spec.js',
        specs: [
          {
            title: 'always passes',
            tests: [
              {
                projectName: 'chromium',
                status: 'expected',
                results: [{ status: 'passed' }, { status: 'passed' }, { status: 'passed' }],
              },
            ],
          },
        ],
      },
    ],
  };
  const res = analyzePlaywrightReport(report);
  assert.equal(res.ok, true);
  assert.equal(res.totalTests, 1);
});

test('cleanup-helper: generates unique [AUTO-TEST] tags and runs teardown in LIFO order collecting errors', async () => {
  const tag1 = createTestTag('Lead Form');
  assert.ok(tag1.startsWith('[AUTO-TEST] lead-form-'));

  const order = [];
  const registry = createCleanupRegistry();
  registry.register('parent', async () => { order.push('parent'); });
  registry.register('broken-child', async () => {
    order.push('broken-child');
    throw new Error('already deleted');
  });
  registry.register('child', async () => { order.push('child'); });

  assert.equal(registry.size(), 3);
  const errors = await registry.runAll();
  assert.deepEqual(order, ['child', 'broken-child', 'parent']);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('broken-child'));
  assert.equal(registry.size(), 0);
});
