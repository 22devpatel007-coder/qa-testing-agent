---
name: qa-feature
description: Universal self-learning Playwright QA workflow for any website. Drafts a test plan from plain English, iterates in a strict human confirmation loop, explores with Playwright ARIA snapshots while capturing console/API errors, writes traceable test notes, generates repo-aware POM + spec files only (no CI/CD YAML), verifies with bug-safe guardrails, and proposes approved lessons for persistent memory.
---

# QA Feature Testing Skill (`qa-feature`)

Use this skill whenever the user wants to test a web feature from plain English and generate verified Playwright test code. Works on **any website** and **any coding agent**.

## Hard Constraints

- **Output test code files ONLY** (Page Objects, `.spec.js`/`.spec.ts`, `test-notes/`, and user-approved `memory/` updates). **Never** create or edit CI/CD workflow files.
- **Never** send or store real passwords/tokens in chat, specs, test notes, or memory files.
- **Never** launch the browser or generate specs until the user approves the plan in Step 3.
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

## Step 3: Human Confirmation Loop (Mandatory)

Track state with `scripts/plan-state.js` so approval is strictly validated:

1. Show the numbered plan (with version `v1`, `v2`, ...) and a one-line diff summary (`[Added / Removed / Updated]`).
2. Ask the user to reply with:
   - **Edits/feedback** -> update the plan, bump version, show the diff, and repeat Step 3.
   - **`undo`** -> revert to the previous plan version and show it again.
   - **`cancel`** -> abort cleanly without opening a browser or writing files.
   - **`test` / `go` / `run` / `yes` / `approve`** (standalone explicit approval) -> lock the plan and proceed to Step 4.
3. Ambiguous replies like `"yes, but remove step 2"` or `"don't test yet"` are **edits, NOT approval**. Keep looping.

## Step 4: Explore & Capture in Playwright

1. Prefer `@playwright/cli` (saves ARIA snapshots to files, token-efficient) or `@playwright/mcp`.
2. Reuse the repo's seed/login helper if present; inject real credentials from `.env` at runtime only.
3. Attach listeners for:
   - `console` errors (`msg.type() === 'error'`)
   - Failed network responses (`response.status() >= 400`)
   - Uncaught `pageerror` exceptions
4. Execute every approved scenario from the locked plan.
5. Record **verified accessible locators** (`getByRole` -> `getByLabel` -> `getByPlaceholder` -> `getByTestId`). Take screenshots **only** on bugs or failures.

## Step 5: Write Structured Test Notes

Save `test-notes/<site>/<feature>.md` using [`templates/test-notes.md`](../../templates/test-notes.md), including:
- Approved plan reference & version
- Environment tested (no secrets!)
- **Acceptance-criteria traceability table**: `ID | Scenario | Status (PASS/FAIL/BUG/NOT TESTED) | Spec | Console/API Errors`
- Verified locators table
- Observed bugs (steps to reproduce, expected vs actual, screenshot path if any)

## Step 6: Generate Repo-Aware Playwright Test Code

1. Match the target repo's exact style (JS CommonJS, JS ESM, or TypeScript; POM folder vs flat specs).
2. Reuse existing page objects and utilities instead of duplicating code.
3. Enforce:
   - Isolated tests (fresh context, unique `[AUTO-TEST]` data, never chain tests)
   - Locator priority: `getByRole` > `getByLabel` > `getByPlaceholder` > `getByTestId`
   - Web-first assertions (`await expect(...).toBeVisible()`) — NO `waitForTimeout()`
   - Env vars for URLs and credentials (`process.env.*`) — NO hardcoded secrets
   - Appropriate tags (`@smoke`, `@regression`, `@integration`) if the repo uses them
4. **Do NOT create or edit CI/CD workflow files.**

## Step 7: Verify, Bug-Safe Heal & Self-Learn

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
     If `check-diff.js` flags weakened assertions, removed `expect(...)`, `test.skip`, `test.only`, or `waitForTimeout`, **reject the change** — log the failure as a real bug in `bugs.md` and stop!
   - Re-run `npx playwright test` after each valid fix.
4. **Self-Learning Proposal (End of Run):**
   - Propose **1–3 concise, reusable lessons** learned from real issues or user feedback (plus any new stable locators / confirmed bugs).
   - **Wait for user approval (`save`)** before writing them with:
     ```bash
     node scripts/memory-check.js add-lesson <site> "<lesson>"
     ```
   - If an older lesson is now outdated (e.g., UI changed), move it to the archive instead of deleting:
     ```bash
     node scripts/memory-check.js retire-lesson <site> "<match>" --reason "<why>"
     ```
5. Report final summary: generated file paths, guardrail status, Playwright pass/fail output, bugs found, and test-notes path.
