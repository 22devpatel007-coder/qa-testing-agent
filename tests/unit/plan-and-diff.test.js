'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createPlan,
  applyUserReply,
  recordNotesReady,
  applyNotesReply,
  canLaunchBrowser,
  canWriteCode,
  classifyReply,
  classifyNotesReply,
} = require('../../scripts/plan-state');
const { checkHealerEdit } = require('../../scripts/check-diff');

test('Unit 4 (positive): confirmation loop iterates, undoes, and approves cleanly', () => {
  let plan = createPlan({
    feature: 'Todo management',
    site: 'todomvc',
    env: 'demo',
    steps: ['Add a todo item', 'Mark todo complete'],
  });
  assert.equal(plan.status, 'awaiting_confirmation');
  assert.equal(canLaunchBrowser(plan), false);
  assert.equal(canWriteCode(plan), false);

  const r1 = applyUserReply(plan, 'add empty input check', ['Add a todo item', 'Mark todo complete', 'Submit empty input']);
  assert.equal(r1.ok, true);
  assert.equal(r1.plan.version, 2);
  assert.deepEqual(r1.plan.lastDiff.added, ['Submit empty input']);
  assert.equal(canLaunchBrowser(r1.plan), false);

  const undone = applyUserReply(r1.plan, 'undo');
  assert.equal(undone.ok, true);
  assert.equal(undone.plan.version, 1);
  assert.equal(undone.plan.steps.length, 2);

  const approved = applyUserReply(undone.plan, 'test');
  assert.equal(approved.ok, true);
  assert.equal(approved.plan.status, 'approved');
  assert.equal(canLaunchBrowser(approved.plan), true);
  assert.equal(canWriteCode(approved.plan), false);
});

test('Unit 4 (positive): Gate #2 pauses after Test Notes, supports re-test loop, then unlocks code generation', () => {
  const plan = applyUserReply(
    createPlan({ feature: 'Lead form', site: 'app', steps: ['Submit valid lead'] }),
    'test'
  ).plan;

  const notes1 = recordNotesReady(plan, 'test-notes/app/lead-form.md');
  assert.equal(notes1.ok, true);
  assert.equal(notes1.plan.status, 'notes_ready');
  assert.equal(notes1.plan.notesVersion, 1);
  assert.equal(canWriteCode(notes1.plan), false);

  // Feedback sends it back to testing/notes instead of writing code
  const retest = applyNotesReply(notes1.plan, 're-test with 100-char name');
  assert.equal(retest.ok, true);
  assert.equal(retest.action, 'retest-requested');
  assert.equal(retest.plan.status, 'approved');
  assert.equal(canWriteCode(retest.plan), false);

  const notes2 = recordNotesReady(retest.plan, 'test-notes/app/lead-form.md');
  assert.equal(notes2.ok, true);
  assert.equal(notes2.plan.notesVersion, 2);

  const writeApproved = applyNotesReply(notes2.plan, 'write');
  assert.equal(writeApproved.ok, true);
  assert.equal(writeApproved.plan.status, 'notes_approved');
  assert.equal(canWriteCode(writeApproved.plan), true);
});

test('Unit 4 (negative): Gate #2 blocks ambiguous replies, premature notes, and notes-only exits cleanly', () => {
  assert.equal(classifyNotesReply('yes, but skip S3').intent, 'revise-notes');
  assert.equal(classifyNotesReply("don't write code yet").intent, 'revise-notes');
  assert.equal(classifyNotesReply('generate!').intent, 'approve-write');
  assert.equal(classifyNotesReply('notes-only').intent, 'notes-only');

  const draft = createPlan({ feature: 'Auth', site: 'app', steps: ['Login'] });
  assert.equal(recordNotesReady(draft, 'test-notes/app/auth.md').ok, false);
  assert.equal(applyNotesReply(draft, 'write').ok, false);

  const approved = applyUserReply(draft, 'go').plan;
  assert.equal(recordNotesReady(approved, '   ').ok, false);
  const notesReady = recordNotesReady(approved, 'test-notes/app/auth.md').plan;
  assert.equal(applyNotesReply(notesReady, '').ok, false);

  const notesOnly = applyNotesReply(notesReady, 'notes-only');
  assert.equal(notesOnly.ok, true);
  assert.equal(notesOnly.plan.status, 'notes_only');
  assert.equal(canWriteCode(notesOnly.plan), false);
  assert.equal(applyNotesReply(notesOnly.plan, 'write').ok, false);
  assert.equal(applyUserReply(notesOnly.plan, 'test').ok, false);
});

test('Unit 4 (negative): ambiguous replies never trigger approval; locked/cancelled cannot mutate', () => {
  assert.equal(classifyReply('yes, but remove phone field').intent, 'revise');
  assert.equal(classifyReply("don't test yet").intent, 'revise');
  assert.equal(classifyReply('add login test').intent, 'revise');
  assert.equal(classifyReply('test!').intent, 'approve');
  assert.equal(classifyReply('cancel').intent, 'cancel');

  const plan = createPlan({ feature: 'Auth', site: 'app', steps: ['Login'] });
  const undoAtV1 = applyUserReply(plan, 'undo');
  assert.equal(undoAtV1.ok, false);

  const cancelled = applyUserReply(plan, 'cancel');
  assert.equal(cancelled.plan.status, 'cancelled');
  assert.equal(canLaunchBrowser(cancelled.plan), false);
  assert.equal(applyUserReply(cancelled.plan, 'test').ok, false);

  const approved = applyUserReply(plan, 'go');
  assert.equal(applyUserReply(approved.plan, 'change step 1', ['New step']).ok, false);
});

test('Unit 4 (positive): checkHealerEdit allows pure locator fix preserving assertions', () => {
  const before = `
    await page.locator('.submit-btn-old').click();
    await expect(page.getByRole('heading', { name: 'Saved' })).toBeVisible();
  `;
  const after = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Saved' })).toBeVisible();
  `;
  const res = checkHealerEdit(before, after);
  assert.equal(res.ok, true);
});

test('Unit 4 (negative): checkHealerEdit blocks skipped tests, sleeps, removed or weakened assertions', () => {
  const before = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved successfully');
    await expect(page.getByRole('heading')).toBeVisible();
  `;

  const skipped = `test.skip('broken', async () => {});`;
  assert.equal(checkHealerEdit(before, skipped).ok, false);

  const slept = `
    await page.waitForTimeout(3000);
    await expect(page.getByRole('status')).toHaveText('Saved successfully');
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  assert.ok(checkHealerEdit(before, slept).issues.some((i) => i.rule === 'added-wait-for-timeout'));

  const weakened = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');
    await expect(page.getByRole('heading')).toBeAttached();
  `;
  const weakRes = checkHealerEdit(before, weakened);
  assert.equal(weakRes.ok, false);
  const rules = new Set(weakRes.issues.map((i) => i.rule));
  assert.ok(rules.has('weakened-assertion-matcher'));
  assert.ok(rules.has('changed-expected-value'));

  const soft = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.soft(page.getByRole('status')).toHaveText('Saved successfully');
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  assert.ok(checkHealerEdit(before, soft).issues.some((i) => i.rule === 'weakened-to-soft-assertion'));
});

test('Unit 4 (edge): createPlan rejects missing feature or empty steps', () => {
  assert.throws(() => createPlan({ feature: '', steps: ['Step 1'] }));
  assert.throws(() => createPlan({ feature: 'Search', steps: ['   '] }));
});

test('Unit 4 (positive): plan-state CLI persists full Gate #1 and Gate #2 lifecycle', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const script = path.resolve(__dirname, '../../scripts/plan-state.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-plan-cli-'));
  const planFile = path.join(dir, 'plan.json');

  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  try {
    assert.equal(run(['init', '--file', planFile, '--feature', 'Checkout', '--site', 'shop', '--env', 'dev', '--step', 'S1: valid order']).status, 0);
    assert.equal(run(['can-launch', planFile]).status, 1);
    assert.equal(run(['can-write-code', planFile]).status, 1);

    // Ambiguous reply stays awaiting_confirmation
    assert.equal(run(['reply', planFile, '--text', 'yes, but add promo code']).status, 0);
    assert.equal(run(['can-launch', planFile]).status, 1);

    // Revise with updated steps -> v2, still awaiting_confirmation
    assert.equal(run(['reply', planFile, '--text', 'add promo', '--step', 'S1: valid order', '--step', 'S2: invalid promo']).status, 0);
    assert.equal(JSON.parse(fs.readFileSync(planFile, 'utf8')).version, 2);

    // Gate #1 approve
    assert.equal(run(['reply', planFile, '--text', 'test']).status, 0);
    assert.equal(run(['can-launch', planFile]).status, 0);
    assert.equal(run(['can-write-code', planFile]).status, 1);

    // Notes ready -> Gate #2 pending
    assert.equal(run(['notes-ready', planFile, '--notes', 'test-notes/shop/checkout.md']).status, 0);
    assert.equal(run(['can-write-code', planFile]).status, 1);

    // Gate #2 approve -> unlocks code writes
    assert.equal(run(['notes-reply', planFile, '--text', 'write']).status, 0);
    assert.equal(run(['can-write-code', planFile]).status, 0);

    const statusRes = run(['status', planFile, '--json']);
    assert.equal(statusRes.status, 0);
    const parsed = JSON.parse(statusRes.stdout);
    assert.equal(parsed.status, 'notes_approved');
    assert.equal(parsed.canWriteCode, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Unit 4 (negative): checkHealerEdit catches multi-line chains, try/catch, conditional expect, truthy downgrades, force, slow, setTimeout, and expect.configure', () => {
  const before = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.getByRole('status')
    ).toHaveText('Saved');
    await expect(page.getByRole('heading')).toBeVisible();
  `;

  const tryCatch = `
    await page.getByRole('button', { name: 'Save' }).click();
    try {
      await expect(page.getByRole('status')).toHaveText('Saved');
    } catch (e) {}
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  const tcRules = new Set(checkHealerEdit(before, tryCatch).issues.map((i) => i.rule));
  assert.ok(tcRules.has('added-try-catch-swallow'));
  assert.ok(tcRules.has('added-empty-catch'));

  const conditional = `
    await page.getByRole('button', { name: 'Save' }).click();
    if (await page.getByRole('status').isVisible()) {
      await expect(page.getByRole('status')).toHaveText('Saved');
    }
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  assert.ok(checkHealerEdit(before, conditional).issues.some((i) => i.rule === 'added-conditional-expect'));

  const truthy = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toBeTruthy();
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  assert.ok(checkHealerEdit(before, truthy).issues.some((i) => i.rule === 'weakened-assertion-matcher'));

  const multiLineChanged = `
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.getByRole('status')
    ).toHaveText('Error occurred');
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  assert.ok(checkHealerEdit(before, multiLineChanged).issues.some((i) => i.rule === 'changed-expected-value'));

  const sneak = `
    test.slow();
    test.setTimeout(90000);
    const softExpect = expect.configure({ timeout: 30000 });
    await page.getByRole('button', { name: 'Save' }).click({ force: true });
    await expect(page.getByRole('status')).toHaveText('Saved');
    await expect(page.getByRole('heading')).toBeVisible();
  `;
  const sneakRules = new Set(checkHealerEdit(before, sneak).issues.map((i) => i.rule));
  assert.ok(sneakRules.has('added-test-slow'));
  assert.ok(sneakRules.has('added-set-timeout'));
  assert.ok(sneakRules.has('added-expect-configure'));
  assert.ok(sneakRules.has('added-force-action'));
});
