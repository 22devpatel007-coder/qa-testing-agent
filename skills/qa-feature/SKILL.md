---
name: qa-feature
description: Universal self-learning Playwright QA workflow for any website. Drafts a test plan from plain English, confirms at Gate #1 before launching Playwright, explores with ARIA snapshots and captures console/API errors, writes traceable test notes, confirms at Gate #2 before writing POM + spec files only (no CI/CD YAML), verifies with bug-safe guardrails, and proposes approved lessons for memory.
---

# QA Feature Testing Skill (`qa-feature`)

Use this skill whenever the user wants to test a web feature from plain English and generate verified Playwright test code. Works on **any website** and **any coding agent**.

## Hard Constraints

- **Output test code files ONLY** (Page Objects, `.spec.js`/`.spec.ts`, `test-notes/`, and user-approved `memory/` updates). **Never** create or edit CI/CD workflow files.
- **Never** send or store real passwords/tokens in chat, specs, test notes, or memory files.
- **Never** launch the browser until Gate #1 is approved (Step 3).
- **Never** write Playwright test code until Gate #2 is approved after Test Notes (Step 6).
- **Never** weaken assertions or add `test.skip` to hide a failing feature.

---

## Step 1: Onboard & Load Memory

1. Identify `<site>` as a lowercase slug (e.g., `todomvc`, `my-app`, `connectiko`).
2. Check `memory/sites/<site>/`:
   - If missing, run:
     ```bash
     node scripts/memory-check.js init <site>
     ```
     Then inspect the target repo to fill `site-profile.md` (language JS/TS, CommonJS/ESM, test directory, POM directory, existing helpers, `.env.example` variable names, coding guide paths).
3. Load **only active memory**:
   - `memory/global-lessons.md`
   - `memory/sites/<site>/site-profile.md`
   - `memory/sites/<site>/locators.md`
   - `memory/sites/<site>/lessons.md`
   - `memory/sites/<site>/bugs.md`
   - **Do NOT** load `archive/lessons-archive.md` unless debugging an old regression.
4. Run environment guard against the target URL and intended action mode:
   ```bash
   node scripts/env-guard.js --url "<target-url>" --env "<env>" --mode "<read|write>"
   ```
   If blocked (e.g., `prod` write), STOP and ask the user.

## Step 2: Draft Test Plan

Convert the user's plain-English request into a numbered checklist covering:
- **Positive (happy path)** scenarios
- **Negative (validation/error)** scenarios
- **Edge cases** (empty input, long strings, reload persistence, duplicate entries)
- **Fake data placeholders** (`{{TEST_EMAIL}}`, `{{TEST_PASSWORD}}`, `[AUTO-TEST]-<timestamp>`)
- **Expected visible result** for each scenario

Use [`templates/test-plan.md`](../../templates/test-plan.md) for formatting. If critical info is missing (target page, role, or destructive action), ask **at most 1–2 short clarifying questions**.

## Step 3: Gate #1 — Human Confirmation Loop (Before Testing)

Persist and validate state with `scripts/plan-state.js` (stored at `.qa-state/plan.json` so `scripts/qa-hook.js` can enforce it automatically):

```bash
node scripts/plan-state.js init --file .qa-state/plan.json --feature "<feature>" --site "<site>" --env "<env>" --step "S1: ..." --step "S2: ..."
node scripts/plan-state.js reply .qa-state/plan.json --text "<user reply>"
```

1. Show the numbered plan (with version `v1`, `v2`, ...) and a one-line diff summary (`[Added / Removed / Updated]`).
2. Ask the user to reply with:
   - **Edits/feedback** -> update the plan, bump version, show the diff, and repeat Step 3.
   - **`undo`** -> revert to the previous plan version and show it again.
   - **`cancel`** -> abort cleanly without opening a browser or writing files.
   - **`test` / `go` / `run` / `yes` / `approve`** (standalone explicit approval) -> lock the plan (`approved`) and proceed to Step 4.
3. Ambiguous replies like `"yes, but remove step 2"` or `"don't test yet"` are **edits, NOT approval**. Keep looping.

## Step 4: Explore & Capture in Playwright

1. Verify Gate #1 before launch: `node scripts/plan-state.js can-launch .qa-state/plan.json`.
2. Prefer `@playwright/cli` (saves ARIA snapshots to files, token-efficient) or `@playwright/mcp`.
3. Reuse the repo's seed/login helper (or [`templates/auth.setup.js`](../../templates/auth.setup.js) `storageState` pattern); inject real credentials from `.env` at runtime only.
4. Capture runtime errors automatically (see [`templates/qa-fixtures.js`](../../templates/qa-fixtures.js)):
   - `console` errors (`msg.type() === 'error'`)
   - Failed network responses (`response.status() >= 400`)
   - Uncaught `pageerror` exceptions
5. Execute every approved scenario from the locked plan and clean up any `[AUTO-TEST]` data created.
6. Record **verified accessible locators** (`getByRole` -> `getByLabel` -> `getByPlaceholder` -> `getByTestId`). Take screenshots **only** on bugs or failures.

## Step 5: Write Structured Test Notes

Save `test-notes/<site>/<feature>.md` using [`templates/test-notes.md`](../../templates/test-notes.md), including:
- Approved plan reference & version
- Environment tested (no secrets!)
- **Acceptance-criteria traceability table**: `ID | Scenario | Status (PASS/FAIL/BUG/NOT TESTED) | Spec | Console/API Errors`
- Verified locators table
- Observed bugs (steps to reproduce, expected vs actual, screenshot path if any)

Update plan state to `notes_ready`:
```bash
node scripts/plan-state.js notes-ready .qa-state/plan.json --notes "test-notes/<site>/<feature>.md"
```

## Step 6: Gate #2 — Human Confirmation Loop (After Test Notes, Before Code)

**STOP and present the Test Notes summary** (pass/fail table, confirmed bugs, console/API errors, verified locators). Ask the user to reply with:
- **`write` / `generate` / `code` / `yes` / `approve` / `go`** (standalone explicit approval) -> lock notes (`notes_approved`) via `node scripts/plan-state.js notes-reply .qa-state/plan.json --text "<reply>"` and proceed to Step 7.
- **Edits / re-test feedback** (e.g., *"re-test S3 with 100 chars"*, *"skip S4, it's a known bug"*) -> return to Step 4/5, update Test Notes, and repeat Step 6.
- **`notes-only` / `done` / `cancel`** -> stop cleanly and keep the Test Notes without writing Playwright test code.

Ambiguous replies like `"yes, but skip S3"` or `"don't write yet"` are **NOT approval**. Keep looping.

## Step 7: Generate Repo-Aware Playwright Test Code

1. Verify Gate #2 before writing code: `node scripts/plan-state.js can-write-code .qa-state/plan.json`.
2. Match the target repo's exact style (JS CommonJS, JS ESM, or TypeScript; POM folder vs flat specs).
3. Reuse existing page objects and utilities, or adapt [`templates/qa-fixtures.js`](../../templates/qa-fixtures.js), [`templates/cleanup-helper.js`](../../templates/cleanup-helper.js), and [`templates/auth.setup.js`](../../templates/auth.setup.js) when missing.
4. Enforce:
   - Isolated tests (fresh context, unique `[AUTO-TEST]` data, LIFO teardown via `cleanup` fixture)
   - Locator priority: `getByRole` > `getByLabel` > `getByPlaceholder` > `getByTestId`
   - Web-first assertions (`await expect(...).toBeVisible()`) — NO `waitForTimeout()`, `{ force: true }`, or `try/catch` around `expect()`
   - Env vars for URLs and credentials (`process.env.*`) — NO hardcoded secrets
   - Appropriate tags (`@smoke`, `@regression`, `@integration`) if the repo uses them
5. **Do NOT create or edit CI/CD workflow files.**

## Step 8: Verify, Bug-Safe Heal, Flake Check & Self-Learn

1. Run the static guardrail check on every generated file:
   ```bash
   node scripts/check-spec.js <path-to-spec-and-page-objects>
   ```
   Fix every reported error and re-run until clean.
2. Run the generated Playwright spec for real:
   ```bash
   npx playwright test <path-to-spec>
   ```
3. If a test fails (max **3** repair attempts):
   - Fix **ONLY locators or wait conditions**.
   - Before keeping any edit, check the diff against the pre-edit version:
     ```bash
     node scripts/check-diff.js --before <old> --after <new>
     ```
     If `check-diff.js` flags weakened assertions, removed `expect(...)`, `test.skip`, `test.only`, `test.slow`, `try/catch` around `expect()`, conditional `expect()`, `{ force: true }`, or `waitForTimeout`, **reject the change** — log the failure as a real bug and stop!
   - Re-run `npx playwright test` after each valid fix.
4. Run the deterministic flakiness check (zero retries):
   ```bash
   node scripts/check-flake.js --repeats 3 <path-to-spec>
   ```
5. **Self-Learning Proposal (End of Run):**
   - Propose **1–3 concise, reusable lessons** learned from real issues or user feedback (plus any new stable locators / confirmed bugs).
   - **Wait for user approval (`save`)** before saving to memory:
     ```bash
     node scripts/memory-check.js add-lesson <site> "<lesson>"
     node scripts/memory-check.js add-locator <site> --element "<name>" --locator "<locator>" --notes "<notes>"
     node scripts/memory-check.js add-bug <site> --title "<title>" --scenario "<id>" --expected "<exp>" --actual "<act>"
     ```
   - If an older lesson is outdated, archive it with `retire-lesson`. If a bug is fixed, mark it resolved with `resolve-bug`.
6. Report final summary: generated file paths, guardrail status, Playwright pass/fail & flake-check output, bugs found, and test-notes path.
