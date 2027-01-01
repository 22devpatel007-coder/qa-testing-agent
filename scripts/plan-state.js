#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const APPROVAL_WORDS = new Set(['test', 'go', 'run', 'yes', 'approve', 'approved', 'start', 'lgtm']);
const UNDO_WORDS = new Set(['undo', 'revert', 'back']);
const CANCEL_WORDS = new Set(['cancel', 'abort', 'stop', 'exit']);

function classifyReply(rawReply) {
  const cleaned = String(rawReply || '').trim().toLowerCase().replace(/[.!]+$/g, '').trim();
  if (!cleaned) return { intent: 'empty' };
  if (CANCEL_WORDS.has(cleaned)) return { intent: 'cancel' };
  if (UNDO_WORDS.has(cleaned)) return { intent: 'undo' };
  if (APPROVAL_WORDS.has(cleaned)) return { intent: 'approve' };
  // Guard against ambiguous replies like "yes, but change step 2" or "don't test yet"
  return { intent: 'revise', feedback: String(rawReply).trim() };
}

function diffSteps(prevSteps = [], nextSteps = []) {
  const prevSet = new Set(prevSteps.map((s) => s.trim()));
  const nextSet = new Set(nextSteps.map((s) => s.trim()));
  const added = nextSteps.filter((s) => !prevSet.has(s.trim()));
  const removed = prevSteps.filter((s) => !nextSet.has(s.trim()));
  return { added, removed };
}

function formatDiffSummary(diff) {
  const parts = [];
  for (const r of diff.removed) parts.push(`- ${r}`);
  for (const a of diff.added) parts.push(`+ ${a}`);
  return parts.length > 0 ? parts.join(' | ') : 'No step changes';
}

function createPlan({ feature, site, steps = [], env = 'dev' } = {}) {
  if (!feature || !String(feature).trim()) {
    throw new Error('Feature name is required.');
  }
  const cleanSteps = steps.map((s) => String(s || '').trim()).filter(Boolean);
  if (cleanSteps.length === 0) {
    throw new Error('Plan must include at least one scenario step.');
  }

  return {
    feature: String(feature).trim(),
    site: String(site || 'default').trim().toLowerCase(),
    env: String(env || 'dev').trim().toLowerCase(),
    status: 'awaiting_confirmation',
    version: 1,
    steps: cleanSteps,
    history: [],
    lastDiff: { added: cleanSteps, removed: [] },
    updatedAt: new Date().toISOString(),
  };
}

function applyUserReply(plan, reply, newSteps = null) {
  if (!plan || !plan.status) {
    throw new Error('Invalid plan object.');
  }
  if (plan.status === 'approved') {
    return { ok: false, action: 'locked', plan, message: 'Plan is already approved and locked. Create a new plan to change it.' };
  }
  if (plan.status === 'cancelled') {
    return { ok: false, action: 'cancelled', plan, message: 'Plan was cancelled. Create a new plan to start again.' };
  }

  const decision = classifyReply(reply);

  if (decision.intent === 'empty') {
    return { ok: false, action: 'empty', plan, message: 'Empty reply. Reply with edits, "undo", "cancel", or "test" to start.' };
  }

  if (decision.intent === 'approve') {
    const next = {
      ...plan,
      status: 'approved',
      approvedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return { ok: true, action: 'approved', plan: next, message: `Locked plan v${next.version}. Ready to launch Playwright.` };
  }

  if (decision.intent === 'cancel') {
    const next = {
      ...plan,
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    };
    return { ok: true, action: 'cancelled', plan: next, message: 'Plan cancelled. Browser was not launched.' };
  }

  if (decision.intent === 'undo') {
    if (!plan.history || plan.history.length === 0) {
      return { ok: false, action: 'nothing-to-undo', plan, message: 'Already at v1; nothing to undo.' };
    }
    const previous = plan.history[plan.history.length - 1];
    const remainingHistory = plan.history.slice(0, -1);
    const diff = diffSteps(plan.steps, previous.steps);
    const next = {
      ...plan,
      version: previous.version,
      steps: previous.steps,
      history: remainingHistory,
      lastDiff: diff,
      status: 'awaiting_confirmation',
      updatedAt: new Date().toISOString(),
    };
    return { ok: true, action: 'undone', plan: next, message: `Reverted to plan v${next.version}. [${formatDiffSummary(diff)}]` };
  }

  // Revise
  if (!Array.isArray(newSteps) || newSteps.filter((s) => String(s || '').trim()).length === 0) {
    return {
      ok: true,
      action: 'revision-requested',
      plan,
      feedback: decision.feedback,
      message: 'Feedback received. Update steps and keep status awaiting_confirmation until user explicitly approves.',
    };
  }

  const cleanSteps = newSteps.map((s) => String(s || '').trim()).filter(Boolean);
  const diff = diffSteps(plan.steps, cleanSteps);
  const next = {
    ...plan,
    version: plan.version + 1,
    steps: cleanSteps,
    history: [...(plan.history || []), { version: plan.version, steps: plan.steps }],
    lastDiff: diff,
    lastFeedback: decision.feedback,
    status: 'awaiting_confirmation',
    updatedAt: new Date().toISOString(),
  };
  return { ok: true, action: 'revised', plan: next, message: `Updated plan to v${next.version}. [${formatDiffSummary(diff)}]` };
}

function canLaunchBrowser(plan) {
  return Boolean(plan && plan.status === 'approved' && Array.isArray(plan.steps) && plan.steps.length > 0);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (cmd === 'classify') {
    const res = classifyReply(args.slice(1).join(' '));
    console.log(JSON.stringify(res));
    return;
  }

  if (cmd === 'can-launch') {
    const filePath = path.resolve(args[1] || '');
    if (!fs.existsSync(filePath)) {
      console.error(`ERROR: Plan file not found: ${args[1]}`);
      process.exit(1);
    }
    const plan = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const ok = canLaunchBrowser(plan);
    console.log(ok ? `ALLOW: Plan v${plan.version} is approved.` : `BLOCK: Plan status is "${plan.status}". Wait for explicit user approval.`);
    process.exit(ok ? 0 : 1);
  }

  console.error('Usage: node scripts/plan-state.js <classify <text> | can-launch <plan.json>>');
  process.exit(2);
}

if (require.main === module) {
  main();
}

module.exports = {
  classifyReply,
  diffSteps,
  formatDiffSummary,
  createPlan,
  applyUserReply,
  canLaunchBrowser,
};
