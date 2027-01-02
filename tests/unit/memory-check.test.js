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

test('Unit 3 (positive): addLocator, addBug, and resolveBug manage locators.md and bugs.md with changelog', () => {
  const { addLocator, addBug, resolveBug } = require('../../scripts/memory-check');
  const root = makeTempRoot();
  try {
    const loc1 = addLocator(root, 'demo-shop', {
      element: 'Save button',
      locator: "page.getByRole('button', { name: 'Save' })",
      notes: 'Primary CTA',
    }, { date: '2027-01-01' });
    assert.equal(loc1.ok, true);
    assert.equal(loc1.status, 'added');

    const locUpdate = addLocator(root, 'demo-shop', {
      element: 'Save button',
      locator: "page.getByRole('button', { name: 'Save changes' })",
      notes: 'Renamed in v2',
    }, { date: '2027-01-02' });
    assert.equal(locUpdate.status, 'updated');

    const locContent = fs.readFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'locators.md'), 'utf8');
    assert.ok(locContent.includes('Save changes'));
    assert.ok(!locContent.includes('Primary CTA'));

    const bug1 = addBug(root, 'demo-shop', {
      title: 'Save button hangs on empty input',
      scenario: 'S3',
      expected: 'Validation error displayed',
      actual: 'Spinner stays visible forever',
      evidence: 'screenshots/bug-s3.png',
    }, { date: '2027-01-01' });
    assert.equal(bug1.ok, true);
    assert.equal(bug1.id, 'BUG-1');

    const bugDup = addBug(root, 'demo-shop', {
      title: 'save button hangs on empty input',
      expected: 'Validation error displayed',
      actual: 'Spinner stays visible forever',
    });
    assert.equal(bugDup.status, 'duplicate');

    const resolved = resolveBug(root, 'demo-shop', 'BUG-1', { date: '2027-01-05', resolution: 'Fixed in v2.1' });
    assert.equal(resolved.ok, true);

    const bugsContent = fs.readFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'bugs.md'), 'utf8');
    assert.ok(bugsContent.includes('RESOLVED (2027-01-05'));
    assert.equal(validateMemory(root).ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Unit 3 (negative): blocks secrets in locators/bugs and flags broken locators table header', () => {
  const { addLocator, addBug } = require('../../scripts/memory-check');
  const root = makeTempRoot();
  try {
    assert.equal(addLocator(root, 'demo-shop', { element: 'Token', locator: 'api_key=nvapi-1234567890abcdef' }).ok, false);
    assert.equal(addBug(root, 'demo-shop', { title: 'Leak', expected: 'ok', actual: 'password=RealPassword123' }).ok, false);

    initSite(root, 'demo-shop');
    fs.writeFileSync(path.join(root, 'memory', 'sites', 'demo-shop', 'locators.md'), '# Locators\nNo table here\n', 'utf8');
    const validation = validateMemory(root);
    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((i) => i.code === 'invalid-locators-table'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
