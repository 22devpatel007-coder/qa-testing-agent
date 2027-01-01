'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { initSite, addLesson, retireLesson, validateMemory, sanitizeSiteSlug } = require('../../scripts/memory-check');

function makeTempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-mem-test-'));
  fs.mkdirSync(path.join(dir, 'memory'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'templates'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'memory', 'global-lessons.md'), '# Global\n\n- [2027-01-01] Prefer getByRole.\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'templates', 'site-profile.md'), '# Site Profile: <site-slug>\n', 'utf8');
  return dir;
}

test('Unit 3 (positive): initSite creates full structure and validateMemory passes', () => {
  const root = makeTempRoot();
  try {
    const res = initSite(root, 'demo-shop');
    assert.equal(res.ok, true);
    assert.ok(fs.existsSync(path.join(res.siteDir, 'lessons.md')));
    assert.ok(fs.existsSync(path.join(res.siteDir, 'archive', 'lessons-archive.md')));
    const validation = validateMemory(root);
    assert.equal(validation.ok, true);
    assert.deepEqual(validation.checkedSites, ['demo-shop']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Unit 3 (positive): addLesson writes new rule and retireLesson archives old rule safely', () => {
  const root = makeTempRoot();
  try {
    const added = addLesson(root, 'demo-shop', 'Wait for spinner hidden before clicking Save.', { date: '2027-01-01' });
    assert.equal(added.ok, true);
    assert.equal(added.status, 'added');

    const retired = retireLesson(root, 'demo-shop', 'spinner hidden', { date: '2027-02-01', reason: 'spinner removed in v2' });
    assert.equal(retired.ok, true);
    assert.equal(retired.activeCount, 0);

    const archiveText = fs.readFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'archive', 'lessons-archive.md'), 'utf8');
    const changelogText = fs.readFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'changelog.md'), 'utf8');
    assert.ok(archiveText.includes('spinner removed in v2'));
    assert.ok(changelogText.includes('ADDED:'));
    assert.ok(changelogText.includes('RETIRED:'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Unit 3 (negative): blocks path traversal, empty lessons, secrets, and missing retire match', () => {
  const root = makeTempRoot();
  try {
    assert.throws(() => sanitizeSiteSlug('../../etc'));
    assert.throws(() => sanitizeSiteSlug('bad/name'));
    assert.equal(addLesson(root, 'demo-shop', '   ').ok, false);
    assert.equal(addLesson(root, 'demo-shop', 'Use api_key=nvapi-1234567890abcdef').ok, false);
    assert.equal(addLesson(root, 'demo-shop', 'Login with password=RealPassword123').ok, false);
    initSite(root, 'demo-shop');
    assert.equal(retireLesson(root, 'demo-shop', 'does-not-exist').ok, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Unit 3 (edge): deduplicates normalized lessons and auto-archives oldest when exceeding cap', () => {
  const root = makeTempRoot();
  try {
    const first = addLesson(root, 'demo-shop', 'Toast disappears in 2s!', { maxActive: 2, date: '2027-01-01' });
    assert.equal(first.status, 'added');
    const dup = addLesson(root, 'demo-shop', 'toast disappears in 2s', { maxActive: 2, date: '2027-01-02' });
    assert.equal(dup.status, 'duplicate');

    addLesson(root, 'demo-shop', 'Second rule', { maxActive: 2, date: '2027-01-03' });
    const third = addLesson(root, 'demo-shop', 'Third rule', { maxActive: 2, date: '2027-01-04' });
    assert.equal(third.activeCount, 2);
    assert.equal(third.archived.length, 1);

    const lessonsContent = fs.readFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'lessons.md'), 'utf8');
    const archiveContent = fs.readFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'archive', 'lessons-archive.md'), 'utf8');
    assert.ok(!lessonsContent.includes('Toast disappears'));
    assert.ok(archiveContent.includes('Toast disappears'));
    assert.equal(validateMemory(root, { maxActive: 2 }).ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
