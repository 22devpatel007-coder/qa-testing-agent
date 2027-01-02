#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DEFAULT_REPEATS = 3;

function buildPlaywrightArgs({ specPaths = [], repeats = DEFAULT_REPEATS, project = '' } = {}) {
  const n = Number(repeats);
  if (!Number.isInteger(n) || n < 2) {
    throw new Error(`--repeats must be an integer >= 2 (got "${repeats}").`);
  }
  const args = ['playwright', 'test', ...specPaths, `--repeat-each=${n}`, '--retries=0', '--reporter=json'];
  if (project) {
    args.push(`--project=${project}`);
  }
  return args;
}

function collectSpecs(suites = [], prefix = []) {
  const specs = [];
  for (const suite of suites) {
    const nextPrefix = suite.title ? [...prefix, suite.title] : prefix;
    for (const spec of suite.specs || []) {
      specs.push({ titlePath: [...nextPrefix, spec.title].join(' > '), spec });
    }
    if (Array.isArray(suite.suites) && suite.suites.length > 0) {
      specs.push(...collectSpecs(suite.suites, nextPrefix));
    }
  }
  return specs;
}

function analyzePlaywrightReport(report) {
  if (!report || !Array.isArray(report.suites)) {
    throw new Error('Invalid Playwright JSON report: missing "suites" array.');
  }

  const collected = collectSpecs(report.suites);
  const byTitle = new Map();

  for (const { titlePath, spec } of collected) {
    for (const testCase of spec.tests || []) {
      const key = testCase.projectName ? `[${testCase.projectName}] ${titlePath}` : titlePath;
      if (!byTitle.has(key)) {
        byTitle.set(key, { title: key, passed: 0, failed: 0, skipped: 0, flakyStatus: false, runs: 0 });
      }
      const stat = byTitle.get(key);
      if (testCase.status === 'flaky') {
        stat.flakyStatus = true;
      }
      for (const result of testCase.results || []) {
        stat.runs += 1;
        if (result.status === 'passed') stat.passed += 1;
        else if (result.status === 'skipped') stat.skipped += 1;
        else stat.failed += 1;
      }
    }
  }

  const passed = [];
  const flaky = [];
  const failed = [];

  for (const stat of byTitle.values()) {
    if (stat.flakyStatus || (stat.passed > 0 && stat.failed > 0)) {
      flaky.push(stat);
    } else if (stat.failed > 0) {
      failed.push(stat);
    } else if (stat.passed > 0) {
      passed.push(stat);
    }
  }

  return {
    ok: flaky.length === 0 && failed.length === 0 && passed.length > 0,
    totalTests: byTitle.size,
    passed,
    flaky,
    failed,
  };
}

function parseArgs(argv) {
  const opts = { specPaths: [], repeats: DEFAULT_REPEATS, project: '', cwd: process.cwd(), report: '', json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--repeats') opts.repeats = Number(argv[++i]);
    else if (token === '--project') opts.project = argv[++i] || '';
    else if (token === '--cwd') opts.cwd = path.resolve(argv[++i] || '.');
    else if (token === '--report') opts.report = path.resolve(argv[++i] || '');
    else if (token === '--json') opts.json = true;
    else opts.specPaths.push(token);
  }
  return opts;
}

function formatSummary(analysis) {
  const lines = [];
  if (analysis.ok) {
    lines.push(`PASS flake check (${analysis.passed.length}/${analysis.totalTests} test(s) passed every repeat with 0 retries)`);
    return lines.join('\n');
  }
  lines.push(`FAIL flake check (${analysis.passed.length} stable, ${analysis.flaky.length} flaky, ${analysis.failed.length} failed)`);
  for (const t of analysis.flaky) {
    lines.push(`  [FLAKY] ${t.title} (passed=${t.passed}, failed=${t.failed})`);
  }
  for (const t of analysis.failed) {
    lines.push(`  [FAIL] ${t.title} (passed=${t.passed}, failed=${t.failed})`);
  }
  if (analysis.totalTests === 0) {
    lines.push('  [EMPTY] No Playwright tests were found or executed.');
  }
  return lines.join('\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  try {
    let report;
    if (opts.report) {
      if (!fs.existsSync(opts.report)) {
        console.error(`ERROR: Report file not found: ${opts.report}`);
        process.exit(2);
      }
      report = JSON.parse(fs.readFileSync(opts.report, 'utf8'));
    } else {
      if (opts.specPaths.length === 0) {
        console.error('Usage: node scripts/check-flake.js [--repeats 3] [--project <name>] [--cwd <dir>] [--json] <spec...>\n       node scripts/check-flake.js --report <playwright-report.json> [--json]');
        process.exit(2);
      }
      const pwArgs = buildPlaywrightArgs(opts);
      const proc = spawnSync('npx', pwArgs, {
        cwd: opts.cwd,
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024,
      });
      if (proc.error) {
        console.error(`ERROR: Failed to run Playwright: ${proc.error.message}`);
        process.exit(1);
      }
      const rawOut = (proc.stdout || '').trim();
      if (!rawOut) {
        console.error(`ERROR: Playwright produced no JSON output.\n${proc.stderr || ''}`);
        process.exit(1);
      }
      const jsonStart = rawOut.indexOf('{');
      if (jsonStart === -1) {
        console.error(`ERROR: Could not find JSON report in Playwright output.\n${rawOut.slice(0, 500)}`);
        process.exit(1);
      }
      report = JSON.parse(rawOut.slice(jsonStart));
    }

    const analysis = analyzePlaywrightReport(report);
    if (opts.json) {
      console.log(JSON.stringify(analysis, null, 2));
    } else {
      console.log(formatSummary(analysis));
    }
    process.exit(analysis.ok ? 0 : 1);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(2);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  DEFAULT_REPEATS,
  buildPlaywrightArgs,
  analyzePlaywrightReport,
  formatSummary,
};
