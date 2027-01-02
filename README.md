# qa-testing-agent

A **universal, self-learning Playwright QA testing agent kit** that works on **any website** and inside **any coding agent** (GitHub Copilot, Claude Code, OpenAI Codex, OpenCode, Cursor, Gemini CLI).

> **Strict scope:** This agent generates **Playwright test code files only** (Page Objects, `.spec.js`/`.spec.ts`, `test-notes/`, and user-approved `memory/` updates). It **never** creates or edits CI/CD workflow files — add tests to CI/CD manually whenever you want.

---

## How It Works (Hybrid Architecture)

Instead of maintaining a fragile custom LLM loop from scratch, this kit combines:

1. **AI Brain** — Your existing coding agent (Copilot, Claude Code, Codex, OpenCode).
2. **Portable Workflow & Memory** — Open-standard `AGENTS.md`, `SKILL.md`, and Git-tracked Markdown memory (`memory/`).
3. **Deterministic Guardrail Scripts** — Zero-dependency Node.js scripts (`scripts/*.js`) that enforce rules LLMs must never forget.

```text
Plain-English feature prompt
          │
          ▼
1. Onboard & Load Memory  → Reads memory/global-lessons.md + memory/sites/<site>/
          │
          ▼
2. Draft Test Plan        → Positive, negative, & edge cases with {{PLACEHOLDERS}}
          │
          ▼
3. Gate #1 Confirm ◄──────┐ Shows versioned plan + diff. Supports edits, undo, cancel.
   (Before Testing)       │ ONLY launches browser after explicit: test / go / run / yes / approve
                          └─┘
          │
          ▼
4. Explore in Playwright  → Uses @playwright/cli or @playwright/mcp ARIA snapshots,
                            captures console errors & 4xx/5xx network responses
          │
          ▼
5. Test Notes             → Writes test-notes/<site>/<feature>.md with traceability table
          │
          ▼
6. Gate #2 Confirm ◄──────┐ Shows Test Notes (results, bugs, locators, API errors).
   (Before Writing Code)  │ • Feedback   → re-test / update notes & loop back here
                          │ • notes-only → stop without generating code
                          │ • write / generate / yes / approve → LOCK & write code!
                          └─┘
          │
          ▼
7. Generate Test Code     → Writes repo-aware POM + .spec.js/.ts (NO CI/CD files)
          │
          ▼
8. Verify & Self-Learn    → Runs check-spec.js, Playwright, bug-safe check-diff.js,
                            and proposes 1–3 lessons saved ONLY after you reply "save"
```

---

## Repository Layout

```text
qa-testing-agent/
├── AGENTS.md                        # Universal rules + 9 guardrails
├── CLAUDE.md                        # Claude Code pointer shim
├── .github/copilot-instructions.md  # GitHub Copilot pointer shim
├── skills/qa-feature/SKILL.md       # Open Agent Skills workflow
├── docs/research.md                 # Architecture & research notes
├── templates/
│   ├── test-plan.md
│   ├── test-notes.md
│   ├── site-profile.md
│   ├── auth.setup.js                 # Multi-role storageState auth template
│   ├── cleanup-helper.js             # Unique [AUTO-TEST] tag + LIFO teardown registry
│   ├── qa-fixtures.js                # Shared console/pageerror/>=400 HTTP + cleanup fixture
│   └── hooks/
│       └── claude-settings.json      # Drop-in PreToolUse/PostToolUse hook config
├── memory/
│   ├── global-lessons.md            # Active tips for ALL websites
│   └── sites/<site>/                # Auto-created per website
│       ├── site-profile.md
│       ├── locators.md
│       ├── lessons.md               # Active learnings (max 40)
│       ├── bugs.md                  # Confirmed real bugs
│       ├── changelog.md             # Added / retired / archived history
│       └── archive/
│           └── lessons-archive.md   # Retired/outdated learnings (kept safely)
├── scripts/
│   ├── check-spec.js                # Unit 1: Static spec & POM guardrail
│   ├── env-guard.js                 # Unit 2: Prod write blocker & secret masker
│   ├── memory-check.js              # Unit 3: Memory manager (lessons, locators, bugs, archive)
│   ├── plan-state.js                # Unit 4a: Confirmation loop state machine & CLI
│   ├── check-diff.js                # Unit 4b: Bug-safe healer diff validator
│   ├── qa-hook.js                   # Tool-level PreToolUse/PostToolUse enforcement hook
│   └── check-flake.js               # Flakiness check (--repeat-each=3 --retries=0)
├── tests/unit/                      # Unit test suites (node:test, zero deps)
├── test-notes/todomvc/              # Real-website proof notes
└── examples/todomvc-proof/          # Runnable real-website proof (POM + spec)
```

---

## Where Does Playwright Run?

- **On your laptop** (VS Code Copilot, Claude Code CLI, Codex CLI, OpenCode): Playwright runs directly on **your machine** using normal Chromium — **no Docker, no VM**, and it can test `localhost` and dev/stage URLs.
- **In a cloud/remote agent**: Playwright runs inside the agent's remote VM (public URLs only).

---

## Quick Setup (Any AI Coding Agent)

1. Copy `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `skills/`, `templates/`, `memory/`, and `scripts/` into any Playwright repo (or keep this repo open as your QA workspace).
2. *(Optional hard enforcement)* Copy `templates/hooks/claude-settings.json` to `.claude/settings.json` in your target repo to enforce Gate #1, Gate #2, CI/CD scope, `env-guard`, `check-spec`, and `check-diff` automatically on tool calls.
3. Connect Playwright to your coding agent:
   - **Token-efficient CLI (recommended for free/limited plans):** `npm install -g @playwright/cli@latest`
   - **MCP server (Copilot / Claude Code / Codex / OpenCode):** `@playwright/mcp@latest`
   - **Optional built-in Playwright Test Agents:** `npx playwright init-agents --loop=vscode` (or `claude` / `codex` / `opencode`).
4. Give your agent a plain-English feature prompt — it will draft the plan and wait in the **Confirmation Loop** until you reply `test`.

---

## Running the Unit Tests & Guardrails

```bash
# Run all unit test suites (zero external dependencies)
npm run test:unit

# Individual guardrails
node scripts/check-spec.js <path-to-spec-or-pom>
node scripts/env-guard.js --url https://dev.example.com --env dev --mode write
node scripts/check-diff.js --before old.spec.js --after new.spec.js
node scripts/check-flake.js --repeats 3 <path-to-spec>
node scripts/qa-hook.js pre-tool --plan .qa-state/plan.json

# Plan state machine CLI (Gate #1 + Gate #2)
node scripts/plan-state.js init --file .qa-state/plan.json --feature "Login" --site app --step "S1: valid login"
node scripts/plan-state.js reply .qa-state/plan.json --text "test"
node scripts/plan-state.js notes-ready .qa-state/plan.json --notes test-notes/app/login.md
node scripts/plan-state.js notes-reply .qa-state/plan.json --text "write"
node scripts/plan-state.js status .qa-state/plan.json
node scripts/plan-state.js can-launch .qa-state/plan.json
node scripts/plan-state.js can-write-code .qa-state/plan.json
node scripts/memory-check.js validate
```

### Self-Learning Memory Commands

```bash
node scripts/memory-check.js init <site-slug>
node scripts/memory-check.js add-lesson <site-slug> "Wait for toast hidden before logout."
node scripts/memory-check.js retire-lesson <site-slug> "toast hidden" --reason "Toast removed in v2"
node scripts/memory-check.js add-locator <site-slug> --element "Submit button" --locator "page.getByRole('button', { name: 'Save' })" --notes "Stable"
node scripts/memory-check.js add-bug <site-slug> --title "Save hangs on empty name" --scenario S3 --expected "Validation error" --actual "Spinner forever"
node scripts/memory-check.js resolve-bug <site-slug> BUG-1 --resolution "Fixed in v2.1"
node scripts/memory-check.js validate
```

---

## Real-Website Proof (`examples/todomvc-proof/`)

Tested end-to-end against `https://demo.playwright.dev/todomvc/` using the exact workflow above:

- `test-notes/todomvc/todo-management.md` — traceability table, verified locators, console error note
- `examples/todomvc-proof/pages/TodoPage.js` — Page Object Model
- `examples/todomvc-proof/tests/todomvc.spec.js` — 6 isolated positive, negative, and edge-case tests

Run it locally:

```bash
cd examples/todomvc-proof
npm install
npx playwright test
```

*(Pass `PW_CHANNEL=chrome` if using system Google Chrome instead of downloaded Playwright Chromium.)*

---

## License

MIT
