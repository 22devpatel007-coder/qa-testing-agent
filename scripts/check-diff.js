#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const WEAKENING_PATTERNS = [
  { rule: 'added-test-skip', re: /\b(?:test|describe)\.skip\s*\(/, message: 'Healer added test.skip() — do not hide failing tests.' },
  { rule: 'added-test-fixme', re: /\b(?:test|describe)\.fixme\s*\(/, message: 'Healer added test.fixme() — do not silence failing tests.' },
  { rule: 'added-test-only', re: /\b(?:test|describe)\.only\s*\(/, message: 'Healer added test.only().' },
  { rule: 'added-wait-for-timeout', re: /\bwaitForTimeout\s*\(/, message: 'Healer added waitForTimeout(); use web-first assertions instead.' },
];

const EXPECT_CALL_RE = /\bexpect(?:\.soft)?\s*\(/g;

function countExpectCalls(content) {
  const matches = String(content || '').match(EXPECT_CALL_RE);
  return matches ? matches.length : 0;
}

function extractAssertions(content) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const results = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\s*\/\//.test(trimmed)) continue;
    if (/\bexpect(?:\.soft)?\s*\(/.test(trimmed)) {
      results.push(trimmed);
    }
  }
  return results;
}

function checkHealerEdit(beforeContent, afterContent) {
  const issues = [];
  const beforeStr = String(beforeContent || '').replace(/\r\n/g, '\n');
  const afterStr = String(afterContent || '').replace(/\r\n/g, '\n');

  const beforeLines = beforeStr.split('\n');
  const afterLines = afterStr.split('\n');
  const beforeLineSet = new Set(beforeLines.map((l) => l.trim()));
  const addedLines = afterLines.map((l) => l.trim()).filter((l) => l && !beforeLineSet.has(l) && !l.startsWith('//'));

  for (const line of addedLines) {
    for (const pat of WEAKENING_PATTERNS) {
      if (pat.re.test(line)) {
        issues.push({ rule: pat.rule, message: pat.message, line });
      }
    }
  }

  const beforeExpectCount = countExpectCalls(beforeStr);
  const afterExpectCount = countExpectCalls(afterStr);
  if (afterExpectCount < beforeExpectCount) {
    issues.push({
      rule: 'removed-assertion',
      message: `Assertion count dropped from ${beforeExpectCount} to ${afterExpectCount}. Log real bugs instead of removing assertions.`,
    });
  }

  // Detect common assertion weakening (e.g., toHaveText -> toContainText, toBeVisible -> toBeAttached, exact -> soft)
  const beforeAsserts = extractAssertions(beforeStr);
  const afterAsserts = extractAssertions(afterStr);

  if (/\bexpect\.soft\s*\(/.test(afterStr) && !/\bexpect\.soft\s*\(/.test(beforeStr)) {
    issues.push({
      rule: 'weakened-to-soft-assertion',
      message: 'Healer converted assertion to expect.soft().',
    });
  }

  const downgradeChecks = [
    { from: /\.toHaveText\(/, to: /\.toContainText\(/, label: 'toHaveText -> toContainText' },
    { from: /\.toBeVisible\(/, to: /\.toBeAttached\(/, label: 'toBeVisible -> toBeAttached' },
    { from: /\.toHaveURL\(/, to: /\.toBeVisible\(/, label: 'toHaveURL -> toBeVisible' },
  ];

  for (const check of downgradeChecks) {
    const beforeStrong = beforeAsserts.filter((a) => check.from.test(a)).length;
    const afterStrong = afterAsserts.filter((a) => check.from.test(a)).length;
    const beforeWeak = beforeAsserts.filter((a) => check.to.test(a)).length;
    const afterWeak = afterAsserts.filter((a) => check.to.test(a)).length;
    if (afterStrong < beforeStrong && afterWeak > beforeWeak) {
      issues.push({
        rule: 'weakened-assertion-matcher',
        message: `Healer weakened assertion (${check.label}).`,
      });
    }
  }

  // Detect changed literal expected value inside toHaveText / toContainText / toHaveValue / toHaveCount
  const extractExpectedValue = (line) => {
    const m = line.match(/\.(toHaveText|toContainText|toHaveValue|toHaveCount)\s*\(\s*([^)]+)\s*\)/);
    return m ? { matcher: m[1], value: m[2].trim() } : null;
  };
  const beforeValues = beforeAsserts.map(extractExpectedValue).filter(Boolean);
  const afterValues = afterAsserts.map(extractExpectedValue).filter(Boolean);
  for (const bv of beforeValues) {
    const stillExistsSameMatcher = afterValues.some((av) => av.matcher === bv.matcher && av.value === bv.value);
    if (stillExistsSameMatcher) continue;
    const sameExactValueOtherMatcher = afterValues.some((av) => av.value === bv.value);
    const hasDifferentValue = afterValues.some((av) => av.value !== bv.value);
    if (!sameExactValueOtherMatcher && hasDifferentValue) {
      issues.push({
        rule: 'changed-expected-value',
        message: `Expected value for .${bv.matcher}(${bv.value}) changed. Confirm with user before updating assertions.`,
      });
    }
  }

  return { ok: issues.length === 0, beforeExpectCount, afterExpectCount, issues };
}

function parseArgs(argv) {
  const opts = { before: '', after: '', json: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--before') opts.before = argv[++i] || '';
    else if (argv[i] === '--after') opts.after = argv[++i] || '';
    else if (argv[i] === '--json') opts.json = true;
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.before || !opts.after) {
    console.error('Usage: node scripts/check-diff.js --before <old-file> --after <new-file> [--json]');
    process.exit(2);
  }
  const beforePath = path.resolve(opts.before);
  const afterPath = path.resolve(opts.after);
  if (!fs.existsSync(beforePath) || !fs.existsSync(afterPath)) {
    console.error('ERROR: Both --before and --after files must exist.');
    process.exit(2);
  }
  const res = checkHealerEdit(fs.readFileSync(beforePath, 'utf8'), fs.readFileSync(afterPath, 'utf8'));
  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else if (res.ok) {
    console.log(`PASS healer diff (${res.beforeExpectCount} -> ${res.afterExpectCount} assertions preserved)`);
  } else {
    console.log('FAIL healer diff (unsafe edit blocked)');
    for (const issue of res.issues) {
      console.log(`  [${issue.rule}] ${issue.message}`);
    }
  }
  process.exit(res.ok ? 0 : 1);
}

if (require.main === module) {
  main();
}

module.exports = { checkHealerEdit, countExpectCalls, extractAssertions };
