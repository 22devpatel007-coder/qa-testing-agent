#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const APPROVAL_WORDS = new Set(['test', 'go', 'run', 'yes', 'approve', 'approved', 'start', 'lgtm']);
const WRITE_APPROVAL_WORDS = new Set(['write', 'generate', 'code', 'yes', 'approve', 'approved', 'go', 'lgtm']);
const NOTES_ONLY_WORDS = new Set(['notes-only', 'notes only', 'done', 'stop', 'cancel', 'abort', 'exit']);
const UNDO_WORDS = new Set(['undo', 'revert', 'back']);
const CANCEL_WORDS = new Set(['cancel', 'abort', 'stop', 'exit']);

function normalizeReply(rawReply) {
  return String(rawReply || '').trim().toLowerCase().replace(/[.!]+$/g, '').trim();
}

function classifyReply(rawReply) {
  const cleaned = normalizeReply(rawReply);
  if (!cleaned) return { intent: 'empty' };
  if (CANCEL_WORDS.has(cleaned)) return { intent: 'cancel' };
  if (UNDO_WORDS.has(cleaned)) return { intent: 'undo' };
  if (APPROVAL_WORDS.has(cleaned)) return { intent: 'approve' };
  // Guard against ambiguous replies like "yes, but change step 2" or "don't test yet"
  return { intent: 'revise', feedback: String(rawReply).trim() };
}

function classifyNotesReply(rawReply) {
  const cleaned = normalizeReply(rawReply);
  if (!cleaned) return { intent: 'empty' };
  if (NOTES_ONLY_WORDS.has(cleaned)) return { intent: 'notes-only' };
  if (WRITE_APPROVAL_WORDS.has(cleaned)) return { intent: 'approve-write' };
  // Guard against ambiguous replies like "yes, but skip S3" or "don't write code yet"
  return { intent: 'revise-notes', feedback: String(rawReply).trim() };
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
    notesPath: null,
    notesVersion: 0,
    updatedAt: new Date().toISOString(),
  };
}

function applyUserReply(plan, reply, newSteps = null) {
  if (!plan || !plan.status) {
    throw new Error('Invalid plan object.');
  }
  if (plan.status === 'approved' || plan.status === 'notes_ready' || plan.status === 'notes_approved') {
    return { ok: false, action: 'locked', plan, message: `Plan is already locked (status: "${plan.status}"). Create a new plan to change it.` };
  }
  if (plan.status === 'cancelled' || plan.status === 'notes_only') {
    return { ok: false, action: 'cancelled', plan, message: `Plan is closed (status: "${plan.status}"). Create a new plan to start again.` };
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
    return { ok: true, action: 'approved', plan: next, message: `Gate #1 approved — locked plan v${next.version}. Ready to launch Playwright.` };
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

function recordNotesReady(plan, notesPath) {
  if (!plan || plan.status !== 'approved') {
    return {
      ok: false,
      action: 'invalid-state',
      plan,
      message: `Cannot mark test notes ready from status "${plan ? plan.status : 'missing'}". Plan must be "approved" first.`,
    };
  }
  const cleanNotesPath = String(notesPath || '').trim();
  if (!cleanNotesPath) {
    return { ok: false, action: 'missing-notes-path', plan, message: 'notesPath is required.' };
  }
  const next = {
    ...plan,
    status: 'notes_ready',
    notesPath: cleanNotesPath,
    notesVersion: (plan.notesVersion || 0) + 1,
    notesReadyAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    action: 'notes-ready',
    plan: next,
    message: `Test notes v${next.notesVersion} saved at ${cleanNotesPath}. Waiting at Gate #2 for user approval before writing Playwright code.`,
  };
}

function applyNotesReply(plan, reply) {
  if (!plan || plan.status !== 'notes_ready') {
    return {
      ok: false,
      action: 'invalid-state',
      plan,
      message: `Gate #2 requires status "notes_ready" (current: "${plan ? plan.status : 'missing'}").`,
    };
  }

  const decision = classifyNotesReply(reply);

  if (decision.intent === 'empty') {
    return {
      ok: false,
      action: 'empty',
      plan,
      message: 'Empty reply. Reply with "write" / "generate" to create test code, feedback to re-test/revise notes, or "notes-only" to stop.',
    };
  }

  if (decision.intent === 'approve-write') {
    const next = {
      ...plan,
      status: 'notes_approved',
      notesApprovedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return {
      ok: true,
      action: 'notes-approved',
      plan: next,
      message: `Gate #2 approved — test notes v${next.notesVersion} locked. Ready to write Playwright test code.`,
    };
  }

  if (decision.intent === 'notes-only') {
    const next = {
      ...plan,
      status: 'notes_only',
      updatedAt: new Date().toISOString(),
    };
    return {
      ok: true,
      action: 'notes-only',
      plan: next,
      message: 'Stopped with Test Notes only. No Playwright test code will be written.',
    };
  }

  // Revise / re-test loops back to "approved" so Playwright can re-run and refresh notes before returning to Gate #2
  const next = {
    ...plan,
    status: 'approved',
    lastNotesFeedback: decision.feedback,
    updatedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    action: 'retest-requested',
    plan: next,
    feedback: decision.feedback,
    message: 'Feedback received at Gate #2. Re-test / update Test Notes, then return to Gate #2 for approval before writing code.',
  };
}

function canLaunchBrowser(plan) {
  return Boolean(plan && plan.status === 'approved' && Array.isArray(plan.steps) && plan.steps.length > 0);
}

function canWriteCode(plan) {
  return Boolean(plan && plan.status === 'notes_approved' && plan.notesPath);
}

function writePlanFile(argPath, plan) {
  const filePath = path.resolve(argPath || '');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
  return filePath;
}

function readPlanFile(argPath) {
  const filePath = path.resolve(argPath || '');
  if (!fs.existsSync(filePath)) {
    throw new Error(`Plan file not found: ${argPath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseFlags(args) {
  const positional = [];
  const flags = { steps: [] };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--step') {
      flags.steps.push(args[++i] || '');
    } else if (token === '--steps-json') {
      const parsed = JSON.parse(args[++i] || '[]');
      if (!Array.isArray(parsed)) throw new Error('--steps-json must be a JSON array.');
      flags.steps = parsed;
    } else if (token === '--file') {
      flags.file = args[++i] || '';
    } else if (token === '--feature') {
      flags.feature = args[++i] || '';
    } else if (token === '--site') {
      flags.site = args[++i] || '';
    } else if (token === '--env') {
      flags.env = args[++i] || '';
    } else if (token === '--text') {
      flags.text = args[++i] || '';
    } else if (token === '--notes') {
      flags.notes = args[++i] || '';
    } else if (token === '--json') {
      flags.json = true;
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function printResult(payload, isJson, summary) {
  if (isJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(summary);
  }
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const { positional, flags } = parseFlags(args.slice(1));

  try {
    if (cmd === 'classify') {
      console.log(JSON.stringify(classifyReply(args.slice(1).join(' '))));
      return;
    }

    if (cmd === 'classify-notes') {
      console.log(JSON.stringify(classifyNotesReply(args.slice(1).join(' '))));
      return;
    }

    if (cmd === 'init') {
      const targetFile = flags.file || positional[0];
      if (!targetFile) {
        throw new Error('Plan file path required (--file <plan.json>).');
      }
      const plan = createPlan({
        feature: flags.feature,
        site: flags.site,
        env: flags.env,
        steps: flags.steps,
      });
      writePlanFile(targetFile, plan);
      printResult({ ok: true, file: targetFile, plan }, flags.json, `CREATED: ${targetFile} (status: ${plan.status}, v${plan.version}, ${plan.steps.length} step(s))`);
      return;
    }

    if (cmd === 'reply') {
      const targetFile = positional[0] || flags.file;
      if (!targetFile) {
        throw new Error('Plan file path required.');
      }
      const plan = readPlanFile(targetFile);
      const replyText = flags.text !== undefined ? flags.text : positional.slice(1).join(' ');
      const newSteps = flags.steps.length > 0 ? flags.steps : null;
      const result = applyUserReply(plan, replyText, newSteps);
      if (result.ok && result.plan) {
        writePlanFile(targetFile, result.plan);
      }
      printResult(result, flags.json, `${result.ok ? 'OK' : 'BLOCK'} [${result.action}]: ${result.message}`);
      process.exit(result.ok ? 0 : 1);
    }

    if (cmd === 'notes-ready') {
      const targetFile = positional[0] || flags.file;
      if (!targetFile) {
        throw new Error('Plan file path required.');
      }
      const plan = readPlanFile(targetFile);
      const notesPath = flags.notes || positional[1] || '';
      const result = recordNotesReady(plan, notesPath);
      if (result.ok && result.plan) {
        writePlanFile(targetFile, result.plan);
      }
      printResult(result, flags.json, `${result.ok ? 'OK' : 'BLOCK'} [${result.action}]: ${result.message}`);
      process.exit(result.ok ? 0 : 1);
    }

    if (cmd === 'notes-reply') {
      const targetFile = positional[0] || flags.file;
      if (!targetFile) {
        throw new Error('Plan file path required.');
      }
      const plan = readPlanFile(targetFile);
      const replyText = flags.text !== undefined ? flags.text : positional.slice(1).join(' ');
      const result = applyNotesReply(plan, replyText);
      if (result.ok && result.plan) {
        writePlanFile(targetFile, result.plan);
      }
      printResult(result, flags.json, `${result.ok ? 'OK' : 'BLOCK'} [${result.action}]: ${result.message}`);
      process.exit(result.ok ? 0 : 1);
    }

    if (cmd === 'status') {
      const targetFile = positional[0] || flags.file;
      const plan = readPlanFile(targetFile);
      const summary = {
        feature: plan.feature,
        site: plan.site,
        env: plan.env,
        status: plan.status,
        version: plan.version,
        notesVersion: plan.notesVersion || 0,
        notesPath: plan.notesPath || null,
        canLaunch: canLaunchBrowser(plan),
        canWriteCode: canWriteCode(plan),
      };
      printResult(
        summary,
        flags.json,
        `STATUS: ${summary.status} | plan v${summary.version} | notes v${summary.notesVersion} | canLaunch=${summary.canLaunch} | canWriteCode=${summary.canWriteCode}`
      );
      return;
    }

    if (cmd === 'can-launch') {
      const plan = readPlanFile(args[1]);
      const ok = canLaunchBrowser(plan);
      console.log(ok ? `ALLOW: Plan v${plan.version} is approved (Gate #1).` : `BLOCK: Plan status is "${plan.status}". Wait for Gate #1 approval before launching Playwright.`);
      process.exit(ok ? 0 : 1);
    }

    if (cmd === 'can-write-code') {
      const plan = readPlanFile(args[1]);
      const ok = canWriteCode(plan);
      console.log(ok ? `ALLOW: Test notes v${plan.notesVersion} approved (Gate #2).` : `BLOCK: Plan status is "${plan.status}". Wait for Gate #2 approval after Test Notes before writing code.`);
      process.exit(ok ? 0 : 1);
    }

    console.error(
      'Usage: node scripts/plan-state.js <init|reply|notes-ready|notes-reply|status|classify|classify-notes|can-launch|can-write-code> ...'
    );
    process.exit(2);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  classifyReply,
  classifyNotesReply,
  diffSteps,
  formatDiffSummary,
  createPlan,
  applyUserReply,
  recordNotesReady,
  applyNotesReply,
  canLaunchBrowser,
  canWriteCode,
  readPlanFile,
  writePlanFile,
};
