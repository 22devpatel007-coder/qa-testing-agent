#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MAX_ACTIVE = 40;
const SECRET_IN_TEXT_RE = /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|nvapi-[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]+)\b\s*[:=]\s*[^\s]{4,}|nvapi-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}/i;
const REQUIRED_SITE_FILES = ['site-profile.md', 'locators.md', 'lessons.md', 'bugs.md', 'changelog.md'];

function sanitizeSiteSlug(site) {
  const raw = String(site || '').trim().toLowerCase();
  if (!raw || !/^[a-z0-9][a-z0-9-_]{0,63}$/.test(raw)) {
    throw new Error(`Invalid site slug "${site}". Use lowercase letters, digits, hyphens, or underscores only (no paths).`);
  }
  return raw;
}

function todayIso(date) {
  if (date) return String(date).slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function normalizeRuleText(text) {
  return String(text || '')
    .replace(/^-\s*/, '')
    .replace(/^\[[0-9]{4}-[0-9]{2}-[0-9]{2}\]\s*/, '')
    .replace(/\[RETIRED[^\]]*\]\s*/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getSiteDir(rootDir, site) {
  const slug = sanitizeSiteSlug(site);
  const sitesRoot = path.resolve(rootDir, 'memory', 'sites');
  const target = path.resolve(sitesRoot, slug);
  if (!target.startsWith(`${sitesRoot}${path.sep}`)) {
    throw new Error(`Resolved path escapes memory/sites directory: ${site}`);
  }
  return target;
}

function ensureFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

function initSite(rootDir, site) {
  const slug = sanitizeSiteSlug(site);
  const siteDir = getSiteDir(rootDir, slug);
  const archiveDir = path.join(siteDir, 'archive');
  fs.mkdirSync(archiveDir, { recursive: true });

  const profileTemplatePath = path.join(rootDir, 'templates', 'site-profile.md');
  const profileContent = fs.existsSync(profileTemplatePath)
    ? fs.readFileSync(profileTemplatePath, 'utf8').replace(/<site-slug>/g, slug)
    : `# Site Profile: ${slug}\n\n- **URL Env Variable:** \`BASE_URL\`\n- **Language / Module:** \`TBD\`\n`;

  ensureFile(path.join(siteDir, 'site-profile.md'), profileContent);
  ensureFile(path.join(siteDir, 'locators.md'), `# Verified Locators: ${slug}\n\n| Element | Locator | Notes |\n| :--- | :--- | :--- |\n`);
  ensureFile(path.join(siteDir, 'lessons.md'), `# Active Lessons: ${slug}\n\nActive site-specific learnings (max ${DEFAULT_MAX_ACTIVE}). Old/outdated entries move to \`archive/lessons-archive.md\`.\n\n`);
  ensureFile(path.join(siteDir, 'bugs.md'), `# Confirmed Bugs: ${slug}\n\nTrack real application bugs so the Healer never masks them as passing tests.\n\n`);
  ensureFile(path.join(siteDir, 'changelog.md'), `# Memory Changelog: ${slug}\n\n`);
  ensureFile(path.join(archiveDir, 'lessons-archive.md'), `# Archived Lessons: ${slug}\n\nRetired or outdated learnings kept for history. Do not load on normal runs.\n\n`);

  return { ok: true, site: slug, siteDir };
}

function parseBulletLines(content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const headerLines = [];
  const bullets = [];
  let seenBullet = false;

  for (const line of lines) {
    if (/^\s*-\s+/.test(line)) {
      seenBullet = true;
      bullets.push(line.trim());
    } else if (!seenBullet) {
      headerLines.push(line);
    } else if (line.trim()) {
      bullets.push(line.trim());
    }
  }
  return { header: headerLines.join('\n').trimEnd(), bullets };
}

function writeLessonsFile(filePath, header, bullets) {
  const body = bullets.length > 0 ? `${bullets.join('\n')}\n` : '';
  fs.writeFileSync(filePath, `${header}\n\n${body}`, 'utf8');
}

function appendChangelog(siteDir, entry) {
  const changelogPath = path.join(siteDir, 'changelog.md');
  fs.appendFileSync(changelogPath, `- ${entry}\n`, 'utf8');
}

function appendArchive(siteDir, line, date, reason) {
  const archivePath = path.join(siteDir, 'archive', 'lessons-archive.md');
  const cleaned = line.replace(/^-\s*/, '');
  const entry = `- [RETIRED ${date}] ${cleaned} (Reason: ${reason})`;
  fs.appendFileSync(archivePath, `${entry}\n`, 'utf8');
  return entry;
}

function addLesson(rootDir, site, lessonText, options = {}) {
  const text = String(lessonText || '').trim().replace(/\s+/g, ' ');
  if (!text) {
    return { ok: false, error: 'Lesson text cannot be empty.' };
  }
  if (SECRET_IN_TEXT_RE.test(text)) {
    return { ok: false, error: 'Refusing to save lesson: looks like it contains a secret or API key.' };
  }

  const maxActive = Number.isInteger(options.maxActive) && options.maxActive > 0 ? options.maxActive : DEFAULT_MAX_ACTIVE;
  const date = todayIso(options.date);
  const { siteDir, site: slug } = initSite(rootDir, site);
  const lessonsPath = path.join(siteDir, 'lessons.md');
  const { header, bullets } = parseBulletLines(fs.readFileSync(lessonsPath, 'utf8'));

  const normNew = normalizeRuleText(text);
  const duplicate = bullets.find((b) => normalizeRuleText(b) === normNew);
  if (duplicate) {
    return { ok: true, site: slug, status: 'duplicate', lesson: duplicate, archived: [] };
  }

  const newLine = `- [${date}] ${text}`;
  bullets.push(newLine);

  const archived = [];
  while (bullets.length > maxActive) {
    const oldest = bullets.shift();
    archived.push(appendArchive(siteDir, oldest, date, `exceeded max active cap (${maxActive})`));
    appendChangelog(siteDir, `[${date}] AUTO-ARCHIVED: ${oldest.replace(/^-\s*/, '')}`);
  }

  writeLessonsFile(lessonsPath, header, bullets);
  appendChangelog(siteDir, `[${date}] ADDED: ${text}`);

  return { ok: true, site: slug, status: 'added', lesson: newLine, activeCount: bullets.length, archived };
}

function retireLesson(rootDir, site, matchText, options = {}) {
  const query = normalizeRuleText(matchText);
  if (!query) {
    return { ok: false, error: 'Match text cannot be empty.' };
  }
  const date = todayIso(options.date);
  const reason = String(options.reason || 'outdated').trim();
  const siteDir = getSiteDir(rootDir, site);
  const lessonsPath = path.join(siteDir, 'lessons.md');
  if (!fs.existsSync(lessonsPath)) {
    return { ok: false, error: `Site memory not found for "${site}".` };
  }

  const { header, bullets } = parseBulletLines(fs.readFileSync(lessonsPath, 'utf8'));
  const idx = bullets.findIndex((b) => normalizeRuleText(b).includes(query));
  if (idx === -1) {
    return { ok: false, error: `No active lesson matching "${matchText}" in ${site}.` };
  }

  const [removed] = bullets.splice(idx, 1);
  writeLessonsFile(lessonsPath, header, bullets);
  const archivedEntry = appendArchive(siteDir, removed, date, reason);
  appendChangelog(siteDir, `[${date}] RETIRED: ${removed.replace(/^-\s*/, '')} (Reason: ${reason})`);

  return { ok: true, site: sanitizeSiteSlug(site), status: 'retired', removed, archivedEntry, activeCount: bullets.length };
}

function escapeTableCell(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function addLocator(rootDir, site, entry = {}, options = {}) {
  const element = escapeTableCell(entry.element);
  const locator = escapeTableCell(entry.locator);
  const notes = escapeTableCell(entry.notes || 'Stable');
  if (!element || !locator) {
    return { ok: false, error: 'Both --element and --locator are required.' };
  }
  const combined = `${element} ${locator} ${notes}`;
  if (SECRET_IN_TEXT_RE.test(combined)) {
    return { ok: false, error: 'Refusing to save locator: looks like it contains a secret or API key.' };
  }

  const date = todayIso(options.date || entry.date);
  const { siteDir, site: slug } = initSite(rootDir, site);
  const locatorsPath = path.join(siteDir, 'locators.md');
  const raw = fs.readFileSync(locatorsPath, 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');

  const normElement = normalizeRuleText(element);
  const rowText = `| ${element} | \`${locator.replace(/^`|`$/g, '')}\` | ${notes} |`;

  let updatedIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('|') || /^\|\s*:?---/.test(line)) continue;
    const cells = splitTableRow(line);
    if (cells[0] && normalizeRuleText(cells[0]) === normElement && normalizeRuleText(cells[0]) !== 'element') {
      updatedIdx = i;
      break;
    }
  }

  if (updatedIdx !== -1) {
    lines[updatedIdx] = rowText;
    fs.writeFileSync(locatorsPath, `${lines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
    appendChangelog(siteDir, `[${date}] UPDATED LOCATOR: ${element} -> ${locator}`);
    return { ok: true, site: slug, status: 'updated', row: rowText };
  }

  const trimmedContent = raw.trimEnd();
  fs.writeFileSync(locatorsPath, `${trimmedContent}\n${rowText}\n`, 'utf8');
  appendChangelog(siteDir, `[${date}] ADDED LOCATOR: ${element} -> ${locator}`);
  return { ok: true, site: slug, status: 'added', row: rowText };
}

function addBug(rootDir, site, entry = {}, options = {}) {
  const title = String(entry.title || '').trim().replace(/\s+/g, ' ');
  const expected = String(entry.expected || '').trim().replace(/\s+/g, ' ');
  const actual = String(entry.actual || '').trim().replace(/\s+/g, ' ');
  const scenario = String(entry.scenario || 'N/A').trim();
  const evidence = String(entry.evidence || 'none').trim();
  const status = String(entry.status || 'OPEN').trim().toUpperCase();
  if (!title || !expected || !actual) {
    return { ok: false, error: 'Bug requires --title, --expected, and --actual.' };
  }
  const combined = `${title} ${expected} ${actual} ${scenario} ${evidence}`;
  if (SECRET_IN_TEXT_RE.test(combined)) {
    return { ok: false, error: 'Refusing to save bug: looks like it contains a secret or API key.' };
  }

  const date = todayIso(options.date || entry.date);
  const { siteDir, site: slug } = initSite(rootDir, site);
  const bugsPath = path.join(siteDir, 'bugs.md');
  const raw = fs.readFileSync(bugsPath, 'utf8').replace(/\r\n/g, '\n');

  const existingIds = raw.match(/\bBUG-(\d+)\b/g) || [];
  const nextNum = existingIds.reduce((max, id) => Math.max(max, Number(id.replace('BUG-', '')) || 0), 0) + 1;
  const bugId = String(entry.id || `BUG-${nextNum}`).trim().toUpperCase();

  const normTitle = normalizeRuleText(title);
  if (raw.includes(`### ${bugId}:`) || raw.split('\n').some((l) => l.startsWith('### ') && normalizeRuleText(l.replace(/^###\s*BUG-\d+:\s*/i, '')) === normTitle)) {
    return { ok: true, site: slug, status: 'duplicate', id: bugId, title };
  }

  const block = [
    `### ${bugId}: ${title}`,
    `- **Status:** ${status}`,
    `- **Date:** ${date}`,
    `- **Scenario:** ${scenario}`,
    `- **Expected:** ${expected}`,
    `- **Actual:** ${actual}`,
    `- **Evidence:** ${evidence}`,
    '',
  ].join('\n');

  fs.writeFileSync(bugsPath, `${raw.trimEnd()}\n\n${block}`, 'utf8');
  appendChangelog(siteDir, `[${date}] ADDED BUG ${bugId}: ${title}`);
  return { ok: true, site: slug, status: 'added', id: bugId, title };
}

function resolveBug(rootDir, site, matchText, options = {}) {
  const query = normalizeRuleText(matchText);
  if (!query) {
    return { ok: false, error: 'Match text (bug ID or title) cannot be empty.' };
  }
  const date = todayIso(options.date);
  const resolution = String(options.resolution || 'fixed').trim();
  if (SECRET_IN_TEXT_RE.test(resolution)) {
    return { ok: false, error: 'Refusing to save resolution: looks like it contains a secret or API key.' };
  }
  const siteDir = getSiteDir(rootDir, site);
  const bugsPath = path.join(siteDir, 'bugs.md');
  if (!fs.existsSync(bugsPath)) {
    return { ok: false, error: `Site memory not found for "${site}".` };
  }

  const lines = fs.readFileSync(bugsPath, 'utf8').replace(/\r\n/g, '\n').split('\n');
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startsWith('### ') && normalizeRuleText(lines[i]).includes(query)) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return { ok: false, error: `No bug matching "${matchText}" in ${site}.` };
  }

  let statusUpdated = false;
  let endIdx = lines.length;
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith('### ')) {
      endIdx = i;
      break;
    }
    if (/^- \*\*Status:\*\*/.test(lines[i])) {
      lines[i] = `- **Status:** RESOLVED (${date} — ${resolution})`;
      statusUpdated = true;
    }
  }
  if (!statusUpdated) {
    lines.splice(endIdx, 0, `- **Status:** RESOLVED (${date} — ${resolution})`);
  }

  fs.writeFileSync(bugsPath, `${lines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
  appendChangelog(siteDir, `[${date}] RESOLVED BUG: ${lines[headerIdx].replace(/^###\s*/, '')} (${resolution})`);
  return { ok: true, site: sanitizeSiteSlug(site), status: 'resolved', header: lines[headerIdx].replace(/^###\s*/, '') };
}

function validateMemory(rootDir, options = {}) {
  const maxActive = Number.isInteger(options.maxActive) && options.maxActive > 0 ? options.maxActive : DEFAULT_MAX_ACTIVE;
  const issues = [];
  const globalPath = path.join(rootDir, 'memory', 'global-lessons.md');

  if (!fs.existsSync(globalPath)) {
    issues.push({ scope: 'global', code: 'missing-file', message: 'memory/global-lessons.md is missing.' });
  } else {
    const gContent = fs.readFileSync(globalPath, 'utf8');
    if (SECRET_IN_TEXT_RE.test(gContent)) {
      issues.push({ scope: 'global', code: 'secret-detected', message: 'Possible secret found in global-lessons.md.' });
    }
    const { bullets } = parseBulletLines(gContent);
    if (bullets.length > maxActive) {
      issues.push({ scope: 'global', code: 'max-active-exceeded', message: `global-lessons.md has ${bullets.length} rules (max ${maxActive}).` });
    }
  }

  const sitesRoot = path.join(rootDir, 'memory', 'sites');
  const checkedSites = [];
  if (fs.existsSync(sitesRoot)) {
    const entries = fs.readdirSync(sitesRoot, { withFileTypes: true }).filter((e) => e.isDirectory());
    for (const entry of entries) {
      const site = entry.name;
      checkedSites.push(site);
      const sDir = path.join(sitesRoot, site);

      for (const reqFile of REQUIRED_SITE_FILES) {
        if (!fs.existsSync(path.join(sDir, reqFile))) {
          issues.push({ scope: site, code: 'missing-file', message: `Missing memory/sites/${site}/${reqFile}` });
        }
      }
      if (!fs.existsSync(path.join(sDir, 'archive', 'lessons-archive.md'))) {
        issues.push({ scope: site, code: 'missing-file', message: `Missing memory/sites/${site}/archive/lessons-archive.md` });
      }

      // Scan all active site markdown files for leaked secrets
      for (const scanFile of ['site-profile.md', 'locators.md', 'bugs.md', 'lessons.md']) {
        const scanPath = path.join(sDir, scanFile);
        if (fs.existsSync(scanPath)) {
          const content = fs.readFileSync(scanPath, 'utf8');
          if (SECRET_IN_TEXT_RE.test(content)) {
            issues.push({ scope: site, code: 'secret-detected', message: `Possible secret found in memory/sites/${site}/${scanFile}.` });
          }
        }
      }

      const locatorsPath = path.join(sDir, 'locators.md');
      if (fs.existsSync(locatorsPath)) {
        const locContent = fs.readFileSync(locatorsPath, 'utf8');
        if (!/\|\s*Element\s*\|\s*Locator\s*\|\s*Notes\s*\|/i.test(locContent)) {
          issues.push({ scope: site, code: 'invalid-locators-table', message: `${site}/locators.md is missing the "| Element | Locator | Notes |" table header.` });
        }
      }

      const lessonsPath = path.join(sDir, 'lessons.md');
      if (fs.existsSync(lessonsPath)) {
        const lContent = fs.readFileSync(lessonsPath, 'utf8');
        const { bullets } = parseBulletLines(lContent);
        if (bullets.length > maxActive) {
          issues.push({ scope: site, code: 'max-active-exceeded', message: `${site}/lessons.md has ${bullets.length} rules (max ${maxActive}).` });
        }
        const seen = new Set();
        for (const b of bullets) {
          const norm = normalizeRuleText(b);
          if (seen.has(norm)) {
            issues.push({ scope: site, code: 'duplicate-lesson', message: `Duplicate lesson in ${site}/lessons.md: ${b}` });
          }
          seen.add(norm);
        }
      }
    }
  }

  return { ok: issues.length === 0, checkedSites, issues };
}

function getFlagValue(args, name, fallback = '') {
  const idx = args.indexOf(name);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : fallback;
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const rootDir = process.cwd();

  try {
    if (cmd === 'init') {
      const res = initSite(rootDir, args[1]);
      console.log(`Initialized memory for site "${res.site}" at ${res.siteDir}`);
    } else if (cmd === 'add-lesson') {
      const res = addLesson(rootDir, args[1], args[2]);
      if (!res.ok) {
        console.error(`ERROR: ${res.error}`);
        process.exit(1);
      }
      console.log(`${res.status.toUpperCase()} (${res.site}): ${res.lesson}`);
      if (res.archived && res.archived.length) {
        console.log(`Archived ${res.archived.length} oldest lesson(s) to archive/lessons-archive.md`);
      }
    } else if (cmd === 'retire-lesson') {
      const reason = getFlagValue(args, '--reason', 'outdated');
      const res = retireLesson(rootDir, args[1], args[2], { reason });
      if (!res.ok) {
        console.error(`ERROR: ${res.error}`);
        process.exit(1);
      }
      console.log(`RETIRED (${res.site}): ${res.removed}`);
    } else if (cmd === 'add-locator') {
      const res = addLocator(rootDir, args[1], {
        element: getFlagValue(args, '--element'),
        locator: getFlagValue(args, '--locator'),
        notes: getFlagValue(args, '--notes', 'Stable'),
      });
      if (!res.ok) {
        console.error(`ERROR: ${res.error}`);
        process.exit(1);
      }
      console.log(`${res.status.toUpperCase()} LOCATOR (${res.site}): ${res.row}`);
    } else if (cmd === 'add-bug') {
      const res = addBug(rootDir, args[1], {
        id: getFlagValue(args, '--id'),
        title: getFlagValue(args, '--title'),
        scenario: getFlagValue(args, '--scenario', 'N/A'),
        expected: getFlagValue(args, '--expected'),
        actual: getFlagValue(args, '--actual'),
        evidence: getFlagValue(args, '--evidence', 'none'),
      });
      if (!res.ok) {
        console.error(`ERROR: ${res.error}`);
        process.exit(1);
      }
      console.log(`${res.status.toUpperCase()} BUG (${res.site}): ${res.id} - ${res.title}`);
    } else if (cmd === 'resolve-bug') {
      const res = resolveBug(rootDir, args[1], args[2], {
        resolution: getFlagValue(args, '--resolution', 'fixed'),
      });
      if (!res.ok) {
        console.error(`ERROR: ${res.error}`);
        process.exit(1);
      }
      console.log(`RESOLVED BUG (${res.site}): ${res.header}`);
    } else if (cmd === 'validate') {
      const res = validateMemory(rootDir);
      if (res.ok) {
        console.log(`PASS memory validation (${res.checkedSites.length} site(s))`);
      } else {
        console.log('FAIL memory validation');
        for (const issue of res.issues) {
          console.log(`  [${issue.scope}/${issue.code}] ${issue.message}`);
        }
        process.exit(1);
      }
    } else {
      console.error('Usage: node scripts/memory-check.js <init|add-lesson|retire-lesson|add-locator|add-bug|resolve-bug|validate> ...');
      process.exit(2);
    }
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  DEFAULT_MAX_ACTIVE,
  sanitizeSiteSlug,
  normalizeRuleText,
  initSite,
  addLesson,
  retireLesson,
  addLocator,
  addBug,
  resolveBug,
  validateMemory,
  parseBulletLines,
};
