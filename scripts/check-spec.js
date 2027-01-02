#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SECRET_ASSIGNMENT_RE = /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|bearer)\b\s*[:=]\s*(['"`])(?!\s*\$\{)([^'"`]{4,})\1/i;
const CREDENTIAL_FILL_RE = /\.(?:fill|type)\s*\(\s*(['"`])(?!(?:process\.env|\[AUTO-TEST\]|\{\{))([^'"`]+)\1\s*\)/i;
const EMAIL_LITERAL_RE = /(['"`])[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)|yopmail\.com|test\.local)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\1/;
const HARDCODED_URL_RE = /(['"`])https?:\/\/(?!localhost\b|127\.0\.0\.1\b|\{\{)([^'"`\s]+)\1/i;
const WAIT_FOR_TIMEOUT_RE = /\bwaitForTimeout\s*\(/;
const TEST_ONLY_RE = /\b(?:test|describe)\.only\s*\(/;
const TEST_SKIP_RE = /\b(?:test|describe)\.skip\s*\(/;
const TEST_FIXME_RE = /\b(?:test|describe)\.fixme\s*\(/;
const TEST_SLOW_RE = /\btest\.slow\s*\(/;
const FORCE_ACTION_RE = /\{\s*[^}]*\bforce\s*:\s*true\b[^}]*\}/;
const XPATH_RE = /\b(?:locator|page\.\$)\s*\(\s*(['"`])(?:xpath=|\/\/)/i;
const BRITTLE_CSS_RE = /\blocator\s*\(\s*(['"`])[^'"`]*(?:>\s*[a-z]+\s*>\s*[a-z]+|:nth-child\()[^'"`]*\1/i;
const EXPECT_RE = /\bexpect(?:\.soft)?\s*\(/;
const EMPTY_TEST_RE = /\btest\s*\(\s*(['"`])[^'"`]+\1\s*,\s*async\s*\([^)]*\)\s*=>\s*\{\s*\}\s*\)/;
const EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/;
const SWALLOWED_EXPECT_RE = /\btry\s*\{[\s\S]*?\bexpect(?:\.soft)?\s*\([\s\S]*?\}\s*catch\b/;
const ALLOW_COMMENT_RE = /\/\/\s*qa-allow:\s*([a-z0-9-]+)\s*(?:-\s*.+)?$/i;

function isSpecFile(filePath) {
  return /\.(?:spec|test)\.(?:js|cjs|mjs|ts|tsx)$/i.test(filePath || '');
}

function stripSingleLineComment(line) {
  // Preserve URLs containing // inside quotes while stripping trailing // comments
  let inQuote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const prev = line[i - 1];
    if (inQuote) {
      if (ch === inQuote && prev !== '\\') {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inQuote = ch;
    } else if (ch === '/' && line[i + 1] === '/') {
      return line.slice(0, i);
    }
  }
  return line;
}

function getAllowedRules(line, prevLine) {
  const allowed = new Set();
  for (const candidate of [line, prevLine]) {
    if (!candidate) continue;
    const match = candidate.match(ALLOW_COMMENT_RE);
    if (match) allowed.add(match[1].toLowerCase());
  }
  return allowed;
}

function checkSpecContent(content, filePath = 'unknown.spec.js', options = {}) {
  const violations = [];
  const allowHardcodedUrls = Boolean(options.allowHardcodedUrls);
  const specMode = options.isSpec !== undefined ? Boolean(options.isSpec) : isSpecFile(filePath);

  if (!content || !content.trim()) {
    violations.push({
      rule: 'empty-file',
      severity: 'error',
      line: 1,
      message: 'File is empty.',
    });
    return { ok: false, file: filePath, violations };
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let inBlockComment = false;
  let codeWithoutComments = '';

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const prevRawLine = i > 0 ? lines[i - 1] : '';
    const lineNo = i + 1;
    let working = rawLine;

    if (inBlockComment) {
      const endIdx = working.indexOf('*/');
      if (endIdx === -1) continue;
      working = working.slice(endIdx + 2);
      inBlockComment = false;
    }

    const startBlock = working.indexOf('/*');
    if (startBlock !== -1) {
      const endBlock = working.indexOf('*/', startBlock + 2);
      if (endBlock === -1) {
        working = working.slice(0, startBlock);
        inBlockComment = true;
      } else {
        working = working.slice(0, startBlock) + working.slice(endBlock + 2);
      }
    }

    const code = stripSingleLineComment(working);
    if (!code.trim()) continue;
    codeWithoutComments += `${code}\n`;

    const allowed = getAllowedRules(rawLine, prevRawLine);
    const addViolation = (rule, severity, message) => {
      if (allowed.has(rule)) return;
      violations.push({ rule, severity, line: lineNo, message });
    };

    if (WAIT_FOR_TIMEOUT_RE.test(code)) {
      addViolation('no-wait-for-timeout', 'error', 'Avoid waitForTimeout(); use web-first assertions or locator auto-waiting.');
    }
    if (TEST_ONLY_RE.test(code)) {
      addViolation('no-test-only', 'error', 'Remove test.only() / describe.only() before saving.');
    }
    if (TEST_SKIP_RE.test(code)) {
      addViolation('no-test-skip', 'error', 'Do not leave test.skip() / describe.skip() in generated tests.');
    }
    if (TEST_FIXME_RE.test(code)) {
      addViolation('no-test-fixme', 'error', 'Do not leave test.fixme() / describe.fixme() in generated tests.');
    }
    if (TEST_SLOW_RE.test(code)) {
      addViolation('no-test-slow', 'error', 'Avoid test.slow(); investigate slow or broken behavior instead.');
    }
    if (FORCE_ACTION_RE.test(code)) {
      addViolation('no-force-action', 'error', 'Avoid { force: true }; fix the locator or wait for actionability instead.');
    }
    if (XPATH_RE.test(code)) {
      addViolation('no-xpath', 'error', 'Avoid XPath locators; prefer getByRole, getByLabel, getByPlaceholder, or getByTestId.');
    }
    if (BRITTLE_CSS_RE.test(code)) {
      addViolation('no-brittle-css', 'error', 'Avoid brittle CSS chains or :nth-child(); prefer accessible locators.');
    }
    if (SECRET_ASSIGNMENT_RE.test(code)) {
      const match = code.match(SECRET_ASSIGNMENT_RE);
      const val = match && match[2] ? match[2] : '';
      if (!val.includes('process.env') && !val.startsWith('{{')) {
        addViolation('no-hardcoded-secret', 'error', 'Possible hardcoded secret/password; read from process.env instead.');
      }
    }
    if (EMAIL_LITERAL_RE.test(code)) {
      addViolation('no-hardcoded-email', 'error', 'Hardcoded non-placeholder email found; use process.env or generated @yopmail.com / @example.com.');
    }
    if (!allowHardcodedUrls && HARDCODED_URL_RE.test(code) && !/process\.env/.test(code)) {
      addViolation('no-hardcoded-url', 'error', 'Hardcoded URL found; use process.env.BASE_URL_* instead.');
    }
    if (/\.fill\s*\(/.test(code) && /password|passwd|secret|token/i.test(code) && CREDENTIAL_FILL_RE.test(code)) {
      if (!/process\.env/.test(code)) {
        addViolation('no-hardcoded-secret', 'error', 'Password/token fill() appears to use a string literal instead of process.env.');
      }
    }
  }

  if (EMPTY_TEST_RE.test(codeWithoutComments)) {
    violations.push({
      rule: 'no-empty-test',
      severity: 'error',
      line: 1,
      message: 'Empty test body detected.',
    });
  }

  if (EMPTY_CATCH_RE.test(codeWithoutComments)) {
    violations.push({
      rule: 'no-empty-catch',
      severity: 'error',
      line: 1,
      message: 'Empty catch {} block detected; never silently swallow errors.',
    });
  }

  if (specMode && SWALLOWED_EXPECT_RE.test(codeWithoutComments)) {
    violations.push({
      rule: 'no-swallowed-expect',
      severity: 'error',
      line: 1,
      message: 'expect() wrapped in try/catch detected; let failed assertions fail the test.',
    });
  }

  if (specMode && !EXPECT_RE.test(codeWithoutComments)) {
    violations.push({
      rule: 'missing-assertion',
      severity: 'error',
      line: 1,
      message: 'Spec file contains no expect() assertion.',
    });
  }

  return {
    ok: violations.filter((v) => v.severity === 'error').length === 0,
    file: filePath,
    violations,
  };
}

function checkSpecFile(filePath, options = {}) {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    return {
      ok: false,
      file: filePath,
      violations: [{ rule: 'file-not-found', severity: 'error', line: 0, message: `File not found: ${filePath}` }],
    };
  }
  const content = fs.readFileSync(absPath, 'utf8');
  return checkSpecContent(content, filePath, options);
}

function parseArgs(argv) {
  const files = [];
  const options = { allowHardcodedUrls: false, json: false };
  for (const arg of argv) {
    if (arg === '--allow-urls') options.allowHardcodedUrls = true;
    else if (arg === '--json') options.json = true;
    else files.push(arg);
  }
  return { files, options };
}

function main() {
  const { files, options } = parseArgs(process.argv.slice(2));
  if (files.length === 0) {
    console.error('Usage: node scripts/check-spec.js [--allow-urls] [--json] <file1> [file2 ...]');
    process.exit(2);
  }
  const results = files.map((file) => checkSpecFile(file, options));
  const ok = results.every((r) => r.ok);

  if (options.json) {
    console.log(JSON.stringify({ ok, results }, null, 2));
  } else {
    for (const r of results) {
      if (r.ok) {
        console.log(`PASS ${r.file}`);
      } else {
        console.log(`FAIL ${r.file}`);
        for (const v of r.violations) {
          console.log(`  L${v.line} [${v.rule}] ${v.message}`);
        }
      }
    }
  }
  process.exit(ok ? 0 : 1);
}

if (require.main === module) {
  main();
}

module.exports = { checkSpecContent, checkSpecFile, isSpecFile, stripSingleLineComment };
