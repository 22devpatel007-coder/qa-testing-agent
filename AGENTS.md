# Universal Self-Learning Playwright QA Testing Agent

These instructions apply to **any coding agent** (GitHub Copilot, Claude Code, OpenAI Codex, OpenCode, Cursor, Gemini CLI) operating on **any web application** (not tied to any single product).

## Scope (Strict)

- **ONLY produce Playwright test code files** (Page Object Model classes + `.spec.js`/`.spec.ts` files), structured `test-notes/`, and approved `memory/` updates.
- **DO NOT create, edit, or delete CI/CD workflow files** (e.g., `.github/workflows/*.yml`, `.gitlab-ci.yml`, `Jenkinsfile`) unless the user explicitly asks for them in that turn. The user adds tests to CI/CD manually.
- **DO NOT touch unrelated repositories or application source code.**

## Core Workflow (2 Human Confirmation Gates)

Always follow the full procedure in [`skills/qa-feature/SKILL.md`](skills/qa-feature/SKILL.md):

1. **Onboard & Load Memory** — Detect repo conventions (JS/TS, CommonJS/ESM, POM vs flat specs, `.env` keys, existing helpers) and load `memory/global-lessons.md` + `memory/sites/<site>/{site-profile.md,locators.md,lessons.md,bugs.md}`.
2. **Draft Test Plan** — Turn the user's plain-English prompt into numbered happy-path, negative, and edge-case scenarios using placeholders (`{{APP_USERNAME}}`, `{{APP_PASSWORD}}`).
3. **Gate #1: Confirm Test Plan (Mandatory)** — Present the plan in plain English with a short `[Added / Removed / Updated]` diff on every edit. Support `undo` and `cancel`. **NEVER launch the browser until the user gives explicit standalone approval** (`test`, `go`, `run`, `yes`, or `approve` — NOT `"yes, but..."` or `"don't test yet"`).
4. **Explore & Verify in Playwright** — Prefer `@playwright/cli` (saves snapshots to files to minimize token usage) or `@playwright/mcp` with accessibility/ARIA snapshots. Only take screenshots on bugs or failures. Record console errors and `4xx/5xx` network responses automatically.
5. **Write Test Notes** — Save `test-notes/<site>/<feature>.md` containing an acceptance-criteria traceability table (`Scenario | Status | Spec | Console/API Errors`), verified locators, URLs, and observed bugs.
6. **Gate #2: Confirm Test Notes Before Writing Code (Mandatory)** — Show the Test Notes summary (results, bugs, console/API errors, verified locators) and wait for explicit approval (`write`, `generate`, `code`, `yes`, `approve`, `go`). If the user gives feedback, re-test / update the notes and return to Gate #2. If the user replies `notes-only` / `done` / `cancel`, stop without writing test code.
7. **Generate Repo-Aware Test Code** — After Gate #2 approval only, reuse existing `pages/`, `utils/`, and project rules. Follow strict locator priority and CI-safe conventions (see below).
8. **Verify, Bug-Safe Heal & Self-Learn** — Run Playwright on the generated spec, run the guardrail scripts, and propose 1–3 concise lessons. Save lessons ONLY after the user approves with `save`.

## The 9 Mandatory Guardrails

1. **Two-Gate Human Confirmation** — Use `node scripts/plan-state.js` (`init`, `reply`, `notes-ready`, `notes-reply`, `status`, `can-launch`, `can-write-code`) with `.qa-state/plan.json` to enforce BOTH gates, and wire `scripts/qa-hook.js` (`templates/hooks/claude-settings.json`) for tool-level blocking:
   - Gate #1 (`can-launch`): `awaiting_confirmation -> approved` before opening Playwright.
   - Gate #2 (`can-write-code`): `notes_ready -> notes_approved` before writing `.spec` / POM files.
2. **Bug-Safe Healer** — When a generated test fails, fix **ONLY locators or waits**. NEVER add `test.skip`, `test.fixme`, `test.only`, `test.slow`, `{ force: true }`, empty `catch {}`, `try/catch` around `expect()`, conditional `if (...) { expect(...) }`, or weaken/rewrite expected values to make a broken feature look green. If actual behavior disagrees with the approved plan, **STOP, capture evidence, and log it in `bugs.md`**. Validate repairs with `node scripts/check-diff.js`.
3. **Seed Auth & Placeholder Secrets** — Never ask for or echo real passwords in chat or memory. Reference credentials through `process.env.*`, use placeholders (`{{TEST_EMAIL}}`, `{{TEST_PASSWORD}}`) during planning, and reuse `templates/auth.setup.js` (`storageState`) + `templates/cleanup-helper.js` for authenticated apps.
4. **Token-Efficient Browser Inspection** — Use ARIA/accessibility snapshots (`@playwright/cli` or `@playwright/mcp`) instead of sending screenshots on every step.
5. **Acceptance-Criteria Traceability** — Every approved scenario must appear in `test-notes/<site>/<feature>.md` with explicit status (`PASS`, `FAIL`, `BUG`, `NOT TESTED`).
6. **Console & Network Error Capture** — Use `templates/qa-fixtures.js` (or equivalent repo fixture) to automatically capture console errors, `pageerror`, and `response.status() >= 400` responses during runs and attach evidence.
7. **Repo-Aware & Locator Priority** — Match target repo conventions. Always prefer:
   1. `page.getByRole(...)`
   2. `page.getByLabel(...)`
   3. `page.getByPlaceholder(...)`
   4. `page.getByTestId(...)`
   Avoid fragile XPath and brittle CSS chains (`> div > span`, `:nth-child(...)`). Never use `page.waitForTimeout(...)`; use web-first assertions (`await expect(...).toBeVisible()`).
8. **Pre-Commit Guardrail & Flake Check** — Before returning the final test script, run `node scripts/check-spec.js <file>` and `node scripts/check-flake.js --repeats 3 <spec>` (zero retries). Every test must be isolated (unique fake data such as `[AUTO-TEST]-<timestamp>`), repeatable, cleaned up via teardown, and free of hardcoded secrets or URLs.
9. **Production Write Protection** — Validate target URLs with `node scripts/env-guard.js --url <url> --env <env> --mode <read|write>`. Block signup, form submit, delete, or mutating actions on `prod`/`production` unless the user explicitly overrides.

## Self-Learning Memory Rules

- Active universal rules: `memory/global-lessons.md`
- Active site rules: `memory/sites/<site>/lessons.md` (max **40** active rules per site)
- Verified locators: `memory/sites/<site>/locators.md` (`add-locator`)
- Confirmed bugs: `memory/sites/<site>/bugs.md` (`add-bug`, `resolve-bug`)
- History log: `memory/sites/<site>/changelog.md`
- Retired/outdated rules: `memory/sites/<site>/archive/lessons-archive.md` (preserved for history; **NOT** loaded on normal runs)
- Validate and maintain memory with `node scripts/memory-check.js`. Never store secrets, cookies, tokens, or real passwords in any memory file.
