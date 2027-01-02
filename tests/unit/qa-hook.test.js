'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPlan, applyUserReply, recordNotesReady, applyNotesReply, writePlanFile } = require('../../scripts/plan-state');
const { evaluatePreTool, evaluatePostTool, isCiWorkflowPath, isPlaywrightCodePath } = require('../../scripts/qa-hook');

function makeWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-hook-test-'));
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
  return dir;
}

test('qa-hook: classifies CI workflow and Playwright paths accurately', () => {
  assert.equal(isCiWorkflowPath('.github/workflows/playwright.yml'), true);
  assert.equal(isCiWorkflowPath('.gitlab-ci.yml'), true);
  assert.equal(isCiWorkflowPath('tests/login.spec.js'), false);

  assert.equal(isPlaywrightCodePath('tests/login.spec.ts'), true);
  assert.equal(isPlaywrightCodePath('pages/LoginPage.js'), true);
  assert.equal(isPlaywrightCodePath('tests/unit/check-spec.test.js'), false);
  assert.equal(isPlaywrightCodePath('README.md'), false);
});

test('qa-hook (pre-tool): always blocks CI/CD workflow edits', () => {
  const dir = makeWorkspace();
  try {
    const res = evaluatePreTool(
      { tool_name: 'Write', tool_input: { file_path: '.github/workflows/ci.yml' } },
      { cwd: dir }
    );
    assert.equal(res.allow, false);
    assert.equal(res.rule, 'no-ci-workflow-edit');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-hook (pre-tool): enforces Gate #1 for browser tools and env-guard for prod URLs', () => {
  const dir = makeWorkspace();
  const planPath = path.join(dir, '.qa-state', 'plan.json');
  try {
    const draft = createPlan({ feature: 'Search', site: 'app', steps: ['Search query'] });
    writePlanFile(planPath, draft);

    // Blocked while awaiting_confirmation
    const blockedMcp = evaluatePreTool(
      { tool_name: 'mcp__playwright__browser_navigate', tool_input: { url: 'https://dev.example.com' } },
      { cwd: dir }
    );
    assert.equal(blockedMcp.allow, false);
    assert.equal(blockedMcp.rule, 'gate-1-browser-blocked');

    const blockedCli = evaluatePreTool(
      { tool_name: 'Bash', tool_input: { command: 'playwright-cli open https://dev.example.com' } },
      { cwd: dir }
    );
    assert.equal(blockedCli.allow, false);
    assert.equal(blockedCli.rule, 'gate-1-browser-blocked');

    // Allowed after Gate #1 approval
    const approved = applyUserReply(draft, 'test').plan;
    writePlanFile(planPath, approved);
    const allowedMcp = evaluatePreTool(
      { tool_name: 'mcp__playwright__browser_navigate', tool_input: { url: 'https://dev.example.com' } },
      { cwd: dir }
    );
    assert.equal(allowedMcp.allow, true);

    // Still blocks writing spec files until Gate #2
    const blockedWrite = evaluatePreTool(
      { tool_name: 'Write', tool_input: { file_path: 'tests/search.spec.js' } },
      { cwd: dir }
    );
    assert.equal(blockedWrite.allow, false);
    assert.equal(blockedWrite.rule, 'gate-2-write-blocked');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-hook (pre-tool): unlocks spec/POM writes after Gate #2 and blocks missing plan when --require-plan is set', () => {
  const dir = makeWorkspace();
  const planPath = path.join(dir, '.qa-state', 'plan.json');
  try {
    const missing = evaluatePreTool(
      { tool_name: 'Write', tool_input: { file_path: 'tests/search.spec.js' } },
      { cwd: dir, requirePlan: true }
    );
    assert.equal(missing.allow, false);
    assert.equal(missing.rule, 'gate-2-missing-plan');

    // Passthrough when no plan exists and requirePlan is false
    const passthrough = evaluatePreTool(
      { tool_name: 'Write', tool_input: { file_path: 'tests/search.spec.js' } },
      { cwd: dir }
    );
    assert.equal(passthrough.allow, true);

    const draft = createPlan({ feature: 'Search', site: 'app', steps: ['Search query'] });
    const approved = applyUserReply(draft, 'test').plan;
    const notesReady = recordNotesReady(approved, 'test-notes/app/search.md').plan;
    const notesApproved = applyNotesReply(notesReady, 'write').plan;
    writePlanFile(planPath, notesApproved);

    assert.equal(
      evaluatePreTool({ tool_name: 'Write', tool_input: { file_path: 'tests/search.spec.js' } }, { cwd: dir }).allow,
      true
    );
    assert.equal(
      evaluatePreTool({ tool_name: 'Bash', tool_input: { command: 'npx playwright test tests/search.spec.js' } }, { cwd: dir }).allow,
      true
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('qa-hook (post-tool): enforces check-spec and bug-safe healer snapshot diff', () => {
  const dir = makeWorkspace();
  const planPath = path.join(dir, '.qa-state', 'plan.json');
  const specFile = path.join(dir, 'tests', 'login.spec.js');
  try {
    const notesApproved = applyNotesReply(
      recordNotesReady(
        applyUserReply(createPlan({ feature: 'Login', site: 'app', steps: ['Valid login'] }), 'test').plan,
        'test-notes/app/login.md'
      ).plan,
      'write'
    ).plan;
    writePlanFile(planPath, notesApproved);

    const original = [
      "const { test, expect } = require('@playwright/test');",
      "test('login', async ({ page }) => {",
      "  await page.locator('.old-btn').click();",
      "  await expect(page.getByRole('heading')).toHaveText('Welcome');",
      '});',
    ].join('\n');
    fs.writeFileSync(specFile, original, 'utf8');

    // Pre-tool in healer mode snapshots original file
    assert.equal(
      evaluatePreTool({ tool_name: 'Edit', tool_input: { file_path: specFile } }, { cwd: dir, healer: true }).allow,
      true
    );

    // Weakening edit is blocked by post-tool check-diff
    const weakened = original.replace(".toHaveText('Welcome')", ".toContainText('Wel')");
    fs.writeFileSync(specFile, weakened, 'utf8');
    const blocked = evaluatePostTool({ tool_name: 'Edit', tool_input: { file_path: specFile } }, { cwd: dir });
    assert.equal(blocked.allow, false);
    assert.ok(blocked.reason.includes('check-diff'));

    // Pure locator fix against the preserved original snapshot passes and clears snapshot
    const healed = original.replace("page.locator('.old-btn')", "page.getByRole('button', { name: 'Sign in' })");
    fs.writeFileSync(specFile, healed, 'utf8');
    const allowed = evaluatePostTool({ tool_name: 'Edit', tool_input: { file_path: specFile } }, { cwd: dir });
    assert.equal(allowed.allow, true);

    // Bad waitForTimeout is blocked by post-tool check-spec
    fs.writeFileSync(specFile, healed.replace("await page.", "await page.waitForTimeout(500);\n  await page."), 'utf8');
    const badSpec = evaluatePostTool({ tool_name: 'Edit', tool_input: { file_path: specFile } }, { cwd: dir });
    assert.equal(badSpec.allow, false);
    assert.ok(badSpec.reason.includes('check-spec'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
