#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { canLaunchBrowser, canWriteCode } = require('./plan-state');
const { checkSpecFile, isSpecFile } = require('./check-spec');
const { checkHealerEdit } = require('./check-diff');
const { evaluateEnvironment } = require('./env-guard');

const CI_FILE_RE = /(?:^|\/)(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.yml|Jenkinsfile|\.circleci\/config\.yml|azure-pipelines\.yml)$/i;
const UNIT_TEST_PATH_RE = /(?:^|\/)(?:tests?|__tests__)\/unit\//i;
const PAGE_OBJECT_PATH_RE = /(?:^|\/)(?:pages|page[-_]?objects)\/[^/]+\.(?:js|cjs|mjs|ts|tsx)$/i;
const WRITE_TOOL_RE = /^(?:write|edit|multiedit|replace_file_content|multi_replace_file_content|write_to_file|create_file|str_replace_editor|notebookedit)$/i;
const SHELL_TOOL_RE = /^(?:bash|shell|run_command|terminal|exec)$/i;
const BROWSER_MCP_TOOL_RE = /(?:playwright|browser_(?:navigate|click|type|fill|snapshot|press_key|select_option|hover|drag|evaluate|install|tabs))/i;
const PLAYWRIGHT_TEST_CMD_RE = /\b(?:npx\s+|pnpm\s+(?:exec\s+)?|yarn\s+|npm\s+exec\s+)?playwright\s+test\b/i;
const PLAYWRIGHT_BROWSER_CMD_RE = /(?:@playwright\/cli\b|\bplaywright-cli\b|\bplaywright\s+(?:open|codegen|cr|wk|ff|screenshot|pdf)\b)/i;
const URL_IN_CMD_RE = /https?:\/\/[^\s'"`]+/gi;

function normalizePath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function isCiWorkflowPath(filePath) {
  return CI_FILE_RE.test(normalizePath(filePath));
}

function isPlaywrightCodePath(filePath) {
  const norm = normalizePath(filePath);
  if (!norm || UNIT_TEST_PATH_RE.test(norm)) return false;
  return isSpecFile(norm) || PAGE_OBJECT_PATH_RE.test(norm);
}

function getToolName(payload) {
  return String(payload?.tool_name || payload?.toolName || payload?.tool || '').trim();
}

function getToolInput(payload) {
  const input = payload?.tool_input || payload?.toolInput || payload?.input || {};
  return input && typeof input === 'object' ? input : {};
}

function extractTargetFile(input) {
  return String(
    input.file_path || input.path || input.TargetFile || input.target_file || input.filename || ''
  ).trim();
}

function extractCommand(input) {
  return String(input.command || input.CommandLine || input.cmd || '').trim();
}

function resolvePlanPath(options = {}, cwd = process.cwd()) {
  if (options.planPath) return path.resolve(cwd, options.planPath);
  if (process.env.QA_PLAN_FILE) return path.resolve(cwd, process.env.QA_PLAN_FILE);
  const defaultPath = path.resolve(cwd, '.qa-state', 'plan.json');
  return fs.existsSync(defaultPath) ? defaultPath : '';
}

function loadPlan(planPath) {
  if (!planPath || !fs.existsSync(planPath)) return null;
  return JSON.parse(fs.readFileSync(planPath, 'utf8'));
}

function getSnapshotDir(cwd, options = {}) {
  if (options.snapshotDir) return path.resolve(cwd, options.snapshotDir);
  return path.resolve(cwd, '.qa-state', 'snapshots');
}

function snapshotFilePath(cwd, filePath, options = {}) {
  const abs = path.resolve(cwd, filePath);
  const key = crypto.createHash('sha256').update(abs).digest('hex').slice(0, 16);
  return path.join(getSnapshotDir(cwd, options), `${key}.snap`);
}

function saveSnapshotIfNeeded(cwd, filePath, options = {}) {
  const abs = path.resolve(cwd, filePath);
  if (!fs.existsSync(abs)) return null;
  const snapPath = snapshotFilePath(cwd, abs, options);
  // Preserve the original pre-heal snapshot until a passing post-tool check clears it
  if (fs.existsSync(snapPath)) return snapPath;
  fs.mkdirSync(path.dirname(snapPath), { recursive: true });
  fs.copyFileSync(abs, snapPath);
  return snapPath;
}

function checkUrlsWithEnvGuard(urls, options = {}) {
  const env = options.env || process.env.TEST_ENV || '';
  const mode = options.mode || process.env.QA_ENV_MODE || 'read';
  for (const url of urls) {
    const res = evaluateEnvironment({
      url,
      env,
      mode,
      allowProd: process.env.QA_ALLOW_PROD === '1',
      confirmProd: process.env.QA_CONFIRM_PROD === '1',
    });
    if (!res.allowed) {
      return {
        allow: false,
        rule: 'env-guard',
        reason: `Blocked by env-guard (${res.classification}/${res.mode}): ${res.reasons.join(' ')}`,
      };
    }
  }
  return { allow: true };
}

function evaluatePreTool(payload, options = {}) {
  const cwd = path.resolve(options.cwd || payload?.cwd || process.cwd());
  const toolName = getToolName(payload);
  const input = getToolInput(payload);
  const targetFile = extractTargetFile(input);
  const command = extractCommand(input);
  const planPath = resolvePlanPath(options, cwd);
  const plan = loadPlan(planPath);
  const requirePlan = Boolean(options.requirePlan || process.env.QA_REQUIRE_PLAN === '1');
  const healerMode = Boolean(options.healer || process.env.QA_HEALER_MODE === '1');

  // 1. Strict scope rule: never edit CI/CD workflow files unless explicitly overridden
  if (WRITE_TOOL_RE.test(toolName) && targetFile && isCiWorkflowPath(targetFile)) {
    if (process.env.QA_ALLOW_CI_EDIT !== '1') {
      return {
        allow: false,
        rule: 'no-ci-workflow-edit',
        reason: `Blocked edit to CI/CD workflow file "${targetFile}". Per AGENTS.md, QA agent outputs test code only.`,
      };
    }
  }

  // 2. Gate #2 enforcement before writing/editing Playwright specs or Page Objects
  if (WRITE_TOOL_RE.test(toolName) && targetFile && isPlaywrightCodePath(targetFile)) {
    if (!plan) {
      if (requirePlan) {
        return {
          allow: false,
          rule: 'gate-2-missing-plan',
          reason: `Blocked write to "${targetFile}": no active QA plan found. Create a plan and pass Gate #1 and Gate #2 first.`,
        };
      }
    } else if (!canWriteCode(plan)) {
      return {
        allow: false,
        rule: 'gate-2-write-blocked',
        reason: `Blocked write to "${targetFile}": plan status is "${plan.status}". Complete Test Notes and get Gate #2 approval (notes_approved) first.`,
      };
    }

    if (healerMode) {
      saveSnapshotIfNeeded(cwd, targetFile, options);
    }
  }

  // 3. Gate #1 & env-guard enforcement before launching browser tools (MCP)
  if (BROWSER_MCP_TOOL_RE.test(toolName)) {
    if (!plan) {
      if (requirePlan) {
        return {
          allow: false,
          rule: 'gate-1-missing-plan',
          reason: `Blocked browser tool "${toolName}": no active QA plan found. Draft a plan and get Gate #1 approval first.`,
        };
      }
    } else if (!canLaunchBrowser(plan) && !canWriteCode(plan)) {
      return {
        allow: false,
        rule: 'gate-1-browser-blocked',
        reason: `Blocked browser tool "${toolName}": plan status is "${plan.status}". Wait for Gate #1 approval before launching Playwright.`,
      };
    }

    if (typeof input.url === 'string' && input.url.trim()) {
      const envCheck = checkUrlsWithEnvGuard([input.url.trim()], options);
      if (!envCheck.allow) return envCheck;
    }
  }

  // 4. Shell Playwright browser / test runner enforcement
  if (SHELL_TOOL_RE.test(toolName) && command) {
    const isBrowserCmd = PLAYWRIGHT_BROWSER_CMD_RE.test(command);
    const isTestCmd = PLAYWRIGHT_TEST_CMD_RE.test(command) && !UNIT_TEST_PATH_RE.test(command);

    if (isBrowserCmd) {
      if (!plan) {
        if (requirePlan) {
          return {
            allow: false,
            rule: 'gate-1-missing-plan',
            reason: 'Blocked Playwright browser command: no active QA plan found. Complete Gate #1 first.',
          };
        }
      } else if (!canLaunchBrowser(plan) && !canWriteCode(plan)) {
        return {
          allow: false,
          rule: 'gate-1-browser-blocked',
          reason: `Blocked Playwright browser command: plan status is "${plan.status}". Wait for Gate #1 approval first.`,
        };
      }
      const urls = command.match(URL_IN_CMD_RE) || [];
      if (urls.length > 0) {
        const envCheck = checkUrlsWithEnvGuard(urls, options);
        if (!envCheck.allow) return envCheck;
      }
    }

    if (isTestCmd && plan && !canWriteCode(plan)) {
      return {
        allow: false,
        rule: 'gate-2-test-blocked',
        reason: `Blocked running Playwright spec: plan status is "${plan.status}". Complete Gate #2 (notes_approved) before executing generated specs.`,
      };
    }
  }

  return { allow: true };
}

function evaluatePostTool(payload, options = {}) {
  const cwd = path.resolve(options.cwd || payload?.cwd || process.cwd());
  const toolName = getToolName(payload);
  const input = getToolInput(payload);
  const targetFile = extractTargetFile(input);

  if (!WRITE_TOOL_RE.test(toolName) || !targetFile || !isPlaywrightCodePath(targetFile)) {
    return { allow: true };
  }

  const absTarget = path.resolve(cwd, targetFile);
  if (!fs.existsSync(absTarget)) {
    return { allow: true };
  }

  const reasons = [];
  const specCheck = checkSpecFile(absTarget, { allowHardcodedUrls: options.allowHardcodedUrls });
  if (!specCheck.ok) {
    const details = specCheck.violations.map((v) => `L${v.line} [${v.rule}] ${v.message}`).join('; ');
    reasons.push(`check-spec failed on ${targetFile}: ${details}`);
  }

  const snapPath = snapshotFilePath(cwd, absTarget, options);
  if (fs.existsSync(snapPath)) {
    const before = fs.readFileSync(snapPath, 'utf8');
    const after = fs.readFileSync(absTarget, 'utf8');
    const diffRes = checkHealerEdit(before, after);
    if (!diffRes.ok) {
      const details = diffRes.issues.map((i) => `[${i.rule}] ${i.message}`).join('; ');
      reasons.push(`check-diff blocked unsafe healer edit on ${targetFile}: ${details}`);
    } else if (reasons.length === 0) {
      fs.unlinkSync(snapPath);
    }
  }

  if (reasons.length > 0) {
    return {
      allow: false,
      rule: 'post-edit-guardrail',
      reason: reasons.join(' | '),
    };
  }

  return { allow: true };
}

function parseCliArgs(argv) {
  const opts = { phase: '', planPath: '', requirePlan: false, healer: false, allowHardcodedUrls: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === 'pre-tool' || arg === 'post-tool') opts.phase = arg;
    else if (arg === '--plan') opts.planPath = argv[++i] || '';
    else if (arg === '--require-plan') opts.requirePlan = true;
    else if (arg === '--healer') opts.healer = true;
    else if (arg === '--allow-urls') opts.allowHardcodedUrls = true;
    else if (arg === '--json') opts.json = true;
  }
  return opts;
}

function readStdinSync() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.phase) {
    console.error('Usage: node scripts/qa-hook.js <pre-tool|post-tool> [--plan <plan.json>] [--require-plan] [--healer] [--allow-urls] [--json]');
    process.exit(2);
  }

  const raw = readStdinSync();
  let payload = {};
  if (raw.trim()) {
    try {
      payload = JSON.parse(raw);
    } catch (err) {
      console.error(`ERROR: Invalid hook JSON payload on stdin: ${err.message}`);
      process.exit(2);
    }
  }

  const result = opts.phase === 'pre-tool'
    ? evaluatePreTool(payload, opts)
    : evaluatePostTool(payload, opts);

  if (opts.json) {
    console.log(JSON.stringify(result));
  }

  if (!result.allow) {
    console.error(`QA GUARDRAIL BLOCK [${result.rule}]: ${result.reason}`);
    // Exit code 2 blocks the tool call in Claude Code hooks and signals a policy violation elsewhere
    process.exit(2);
  }
  process.exit(0);
}

if (require.main === module) {
  main();
}

module.exports = {
  isCiWorkflowPath,
  isPlaywrightCodePath,
  resolvePlanPath,
  snapshotFilePath,
  evaluatePreTool,
  evaluatePostTool,
};
