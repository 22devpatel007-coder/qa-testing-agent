'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlan, applyUserReply, canLaunchBrowser, classifyReply } = require('../../scripts/plan-state');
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
