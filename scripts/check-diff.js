#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { stripSingleLineComment } = require('./check-spec');

const WEAKENING_PATTERNS = [
  { rule: 'added-test-skip', re: /\b(?:test|describe)\.skip\s*\(/, message: 'Healer added test.skip() — do not hide failing tests.' },
  { rule: 'added-test-fixme', re: /\b(?:test|describe)\.fixme\s*\(/, message: 'Healer added test.fixme() — do not silence failing tests.' },
  { rule: 'added-test-only', re: /\b(?:test|describe)\.only\s*\(/, message: 'Healer added test.only().' },
  { rule: 'added-test-slow', re: /\btest\.slow\s*\(/, message: 'Healer added test.slow() — investigate slow/broken app behavior instead.' },
  { rule: 'added-wait-for-timeout', re: /\bwaitForTimeout\s*\(/, message: 'Healer added waitForTimeout(); use web-first assertions instead.' },
  { rule: 'added-set-timeout', re: /\b(?:test\.)?setTimeout\s*\(/, message: 'Healer modified timeout (setTimeout / test.setTimeout) instead of fixing locator or reporting bug.' },
  { rule: 'added-force-action', re: /\{\s*[^}]*\bforce\s*:\s*true\b[^}]*\}/, message: 'Healer added { force: true } bypassing Playwright actionability checks.' },
  { rule: 'added-expect-configure', re: /\bexpect\.configure\s*\(/, message: 'Healer added expect.configure() — do not weaken global assertion settings.' },
];

const EXPECT_CALL_RE = /\bexpect(?:\.soft)?\s*\(/g;
const TRY_EXPECT_CATCH_RE = /\btry\s*\{[\s\S]*?\bexpect(?:\.soft)?\s*\([\s\S]*?\}\s*catch\b/g;
const EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;

function countConditionalExpects(source) {
  const ifRe = /\bif\s*\(/g;
  let count = 0;
  let match;
  while ((match = ifRe.exec(source)) !== null) {
    let i = match.index + match[0].length - 1;
    let depth = 0;
    let inQuote = null;
    // Walk balanced (...) of the if condition
    for (; i < source.length; i += 1) {
      const ch = source[i];
      const prev = source[i - 1];
      if (inQuote) {
        if (ch === inQuote && prev !== '\\') inQuote = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inQuote = ch;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
      }
    }
    while (i < source.length && /\s/.test(source[i])) i += 1;
    if (source[i] === '{') {
      const bodyStart = i + 1;
      let braceDepth = 0;
      inQuote = null;
      for (; i < source.length; i += 1) {
        const ch = source[i];
        const prev = source[i - 1];
        if (inQuote) {
          if (ch === inQuote && prev !== '\\') inQuote = null;
          continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
          inQuote = ch;
          continue;
        }
        if (ch === '{') braceDepth += 1;
        else if (ch === '}') {
          braceDepth -= 1;
          if (braceDepth === 0) break;
        }
      }
      const body = source.slice(bodyStart, i);
      if (/\bexpect(?:\.soft)?\s*\(/.test(body)) count += 1;
    } else {
      // Single-statement if without braces
      const endLine = source.indexOf('\n', i);
      const stmt = endLine === -1 ? source.slice(i) : source.slice(i, endLine);
      if (/\bexpect(?:\.soft)?\s*\(/.test(stmt)) count += 1;
    }
  }
  return count;
}

function stripAllComments(content) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  let inBlockComment = false;
  const out = [];
  for (const rawLine of lines) {
    let working = rawLine;
    if (inBlockComment) {
      const endIdx = working.indexOf('*/');
      if (endIdx === -1) {
        out.push('');
        continue;
      }
      working = working.slice(endIdx + 2);
      inBlockComment = false;
    }
    while (working.includes('/*')) {
      const startBlock = working.indexOf('/*');
      const endBlock = working.indexOf('*/', startBlock + 2);
      if (endBlock === -1) {
        working = working.slice(0, startBlock);
        inBlockComment = true;
        break;
      }
      working = working.slice(0, startBlock) + working.slice(endBlock + 2);
    }
    out.push(stripSingleLineComment(working));
  }
  return out.join('\n');
}

function countExpectCalls(content) {
  const clean = stripAllComments(content);
  const matches = clean.match(EXPECT_CALL_RE);
  return matches ? matches.length : 0;
}

function countMatches(text, regex) {
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  const matches = text.match(re);
  return matches ? matches.length : 0;
}

function extractAssertions(content) {
  // Walk balanced parentheses from each expect(...) call through chained matcher calls (supports multi-line chains)
  const clean = stripAllComments(content);
  const results = [];
  const startRe = /\bexpect(?:\.soft)?\s*\(/g;
  let match;

  while ((match = startRe.exec(clean)) !== null) {
    const startIdx = match.index;
    let i = startIdx + match[0].length - 1;
    let depth = 0;
    let inQuote = null;

    for (; i < clean.length; i += 1) {
      const ch = clean[i];
      const prev = clean[i - 1];
      if (inQuote) {
        if (ch === inQuote && prev !== '\\') inQuote = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inQuote = ch;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
      }
    }

    // Consume chained matcher calls like .not.toHaveText(...)
    while (i < clean.length) {
      const rest = clean.slice(i);
      const chainMatch = rest.match(/^\s*\.\s*(?:not\s*\.\s*)?[A-Za-z_][A-Za-z0-9_]*\s*\(?/);
      if (!chainMatch) break;
      const chunk = chainMatch[0];
      i += chunk.length;
      if (chunk.endsWith('(')) {
        depth = 1;
        inQuote = null;
        for (; i < clean.length; i += 1) {
          const ch = clean[i];
          const prev = clean[i - 1];
          if (inQuote) {
            if (ch === inQuote && prev !== '\\') inQuote = null;
            continue;
          }
          if (ch === "'" || ch === '"' || ch === '`') {
            inQuote = ch;
            continue;
          }
          if (ch === '(') depth += 1;
          else if (ch === ')') {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              break;
            }
          }
        }
      } else {
        // Property access like .not — continue loop to grab matcher call
      }
    }

    const stmt = clean.slice(startIdx, i).replace(/\s+/g, ' ').trim();
    if (stmt) results.push(stmt);
  }

  return results;
}

const MATCHER_RANK = [
  { name: 'toHaveText', re: /\.toHaveText\(/, weakTargets: ['toContainText', 'toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toContainText', re: /\.toContainText\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toHaveValue', re: /\.toHaveValue\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toHaveCount', re: /\.toHaveCount\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toHaveURL', re: /\.toHaveURL\(/, weakTargets: ['toBeVisible', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toHaveAttribute', re: /\.toHaveAttribute\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toStrictEqual', re: /\.toStrictEqual\(/, weakTargets: ['toMatchObject', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toEqual', re: /\.toEqual\(/, weakTargets: ['toMatchObject', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toBeChecked', re: /\.toBeChecked\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toBeEnabled', re: /\.toBeEnabled\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toBeDisabled', re: /\.toBeDisabled\(/, weakTargets: ['toBeVisible', 'toBeAttached', 'toBeTruthy', 'toBeDefined'] },
  { name: 'toBeVisible', re: /\.toBeVisible\(/, weakTargets: ['toBeAttached', 'toBeTruthy', 'toBeDefined'] },
];

const WEAK_MATCHER_RES = {
  toContainText: /\.toContainText\(/,
  toBeVisible: /\.toBeVisible\(/,
  toBeAttached: /\.toBeAttached\(/,
  toBeTruthy: /\.toBeTruthy\(/,
  toBeDefined: /\.toBeDefined\(/,
  toMatchObject: /\.toMatchObject\(/,
};

function checkHealerEdit(beforeContent, afterContent) {
  const issues = [];
  const beforeStr = stripAllComments(beforeContent);
  const afterStr = stripAllComments(afterContent);

  const beforeLines = beforeStr.split('\n');
  const afterLines = afterStr.split('\n');
  const beforeLineSet = new Set(beforeLines.map((l) => l.trim()));
  const addedLines = afterLines.map((l) => l.trim()).filter((l) => l && !beforeLineSet.has(l));

  for (const line of addedLines) {
    for (const pat of WEAKENING_PATTERNS) {
      if (pat.re.test(line)) {
        issues.push({ rule: pat.rule, message: pat.message, line });
      }
    }
  }

  // Structural weakening checks across multi-line blocks
  if (countMatches(afterStr, TRY_EXPECT_CATCH_RE) > countMatches(beforeStr, TRY_EXPECT_CATCH_RE)) {
    issues.push({
      rule: 'added-try-catch-swallow',
      message: 'Healer wrapped expect() inside try/catch — do not swallow failed assertions.',
    });
  }
  if (countMatches(afterStr, EMPTY_CATCH_RE) > countMatches(beforeStr, EMPTY_CATCH_RE)) {
    issues.push({
      rule: 'added-empty-catch',
      message: 'Healer added an empty catch {} block that may silence failures.',
    });
  }
  if (countConditionalExpects(afterStr) > countConditionalExpects(beforeStr)) {
    issues.push({
      rule: 'added-conditional-expect',
      message: 'Healer wrapped expect() inside an if (...) block — assertions must run unconditionally.',
    });
  }

  const beforeExpectCount = countExpectCalls(beforeStr);
  const afterExpectCount = countExpectCalls(afterStr);
  if (afterExpectCount < beforeExpectCount) {
    issues.push({
      rule: 'removed-assertion',
      message: `Assertion count dropped from ${beforeExpectCount} to ${afterExpectCount}. Log real bugs instead of removing assertions.`,
    });
  }

  const beforeAsserts = extractAssertions(beforeStr);
  const afterAsserts = extractAssertions(afterStr);

  if (/\bexpect\.soft\s*\(/.test(afterStr) && !/\bexpect\.soft\s*\(/.test(beforeStr)) {
    issues.push({
      rule: 'weakened-to-soft-assertion',
      message: 'Healer converted assertion to expect.soft().',
    });
  }

  const reportedPairs = new Set();
  for (const entry of MATCHER_RANK) {
    const beforeStrong = beforeAsserts.filter((a) => entry.re.test(a)).length;
    const afterStrong = afterAsserts.filter((a) => entry.re.test(a)).length;
    if (afterStrong >= beforeStrong) continue;

    for (const target of entry.weakTargets) {
      const targetRe = WEAK_MATCHER_RES[target];
      const beforeWeak = beforeAsserts.filter((a) => targetRe.test(a)).length;
      const afterWeak = afterAsserts.filter((a) => targetRe.test(a)).length;
      if (afterWeak > beforeWeak) {
        const key = `${entry.name}->${target}`;
        if (!reportedPairs.has(key)) {
          reportedPairs.add(key);
          issues.push({
            rule: 'weakened-assertion-matcher',
            message: `Healer weakened assertion (${entry.name} -> ${target}).`,
          });
        }
      }
    }
  }

  // Detect changed literal expected value inside exact-value matchers (supports multi-line chains)
  const extractExpectedValue = (stmt) => {
    const m = stmt.match(/\.(toHaveText|toContainText|toHaveValue|toHaveCount|toHaveURL)\s*\(\s*([^)]+)\s*\)/);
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
