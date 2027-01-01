# Step 1 Research Notes: Universal Self-Learning Playwright QA Agent

Date: 2027-01-01

## 1. Agent Standards & Cross-Tool Portability

- **Open Agent Skills standard (`SKILL.md`)** (published Dec 2025, donated to the Linux Foundation's Agentic AI Foundation in Oct 2026) is supported across **Claude Code, OpenAI Codex, GitHub Copilot, OpenCode, Cursor, and Gemini CLI**.
- **`AGENTS.md` vs `SKILL.md` vs Scripts:**
  - `AGENTS.md` loads in every session and holds concise repo facts, hard guardrails, and scope rules.
  - `SKILL.md` loads on demand and holds step-by-step procedures. Keep YAML frontmatter `description` well under **1,536 characters** (Claude Code truncation limit) and `name` descriptive (Codex lists skill names/paths first).
  - Thin shims (`CLAUDE.md`, `.github/copilot-instructions.md`) ensure automatic discovery across tools without duplicating rules.
  - Local deterministic scripts (`scripts/*.js`) never bloat the LLM context window — only their stdout/stderr enters context.

## 2. Browser Automation Layer

- **Playwright CLI (`@playwright/cli`) vs Playwright MCP (`@playwright/mcp`):**
  - Both drive real browsers deterministically using **ARIA/accessibility snapshots** — no vision model required, far fewer tokens, and higher locator precision than screenshot-coordinate agents.
  - `@playwright/cli` writes snapshots to YAML files on disk rather than injecting large trees into every chat turn, making it significantly more token-efficient on free or rate-limited plans.
  - `@playwright/mcp` works directly inside MCP-compatible clients (`VS Code`, `Claude Code`, `Codex`, `Cursor`, `OpenCode`).
- **Playwright Built-in Test Agents (`playwright.dev/docs/test-agents`):**
  - Playwright 1.56+ ships `planner`, `generator`, and `healer` definitions via `npx playwright init-agents --loop=vscode|claude|codex|opencode` (VS Code 1.105+ required).
  - **Known gaps we explicitly solve in this kit:**
    1. No built-in strict **human confirmation loop** before browser launch.
    2. Default **healer** can weaken assertions or mark broken tests as `test.skip()` to force a green run — hiding real bugs. Our `scripts/check-diff.js` blocks that deterministically.
    3. No built-in **acceptance-criteria traceability** or **console/`4xx–5xx` API error** notes template.
    4. No built-in **cross-session, per-site self-learning memory** with active/archive separation.

## 3. Playwright Best Practices (Production Test Code)

1. **Locator Priority:** `getByRole` -> `getByLabel` -> `getByPlaceholder` -> `getByTestId`. Avoid fragile CSS chains and XPath.
2. **Web-First Assertions:** Use auto-retrying `await expect(locator)...` — ban fixed sleeps (`waitForTimeout`).
3. **Page Object Model (POM):** Keep POM classes thin (locators + user actions); keep business assertions explicit in specs.
4. **Test Isolation:** Fresh context per test, unique data per run (`[AUTO-TEST]-<timestamp>`), no chained test dependencies.
5. **Secrets & Safety:** Keep URLs and credentials in `.env` (`process.env.*`), block mutating tests on `prod` by default, and use placeholder tokens in plans/chat.

## 4. Architecture Decision: Hybrid (Option A + Thin Deterministic Guardrails)

Pure custom LLM loops (Option B) turn QA engineering into maintaining retries, context compaction, streaming, and provider adapters. A **Hybrid** approach wins for long-term reliability:

- **Reasoning layer:** Existing coding agents (Copilot / Claude Code / Codex / OpenCode) — automatically improves as frontier models improve.
- **Process & self-learning layer:** Plain Markdown (`AGENTS.md`, `SKILL.md`, `memory/`) — version-controlled, human-readable, portable to any website.
- **Enforcement layer:** Zero-dependency Node.js scripts (`scripts/*.js`) — deterministic guarantees where LLMs can forget (secrets, prod guard, weakened assertions, memory hygiene, confirmation state).
- **Output layer:** Pure Playwright test code only — zero AI at runtime, zero unsolicited CI/CD YAML files.

## 5. References

- Agent Skills open standard (`SKILL.md`): https://www.aiagentslab.com/blog/agent-skills-open-standard
- Playwright Best Practices: https://playwright.dev/docs/best-practices
- Playwright Page Object Models: https://playwright.dev/docs/pom
- Playwright Test Agents: https://playwright.dev/docs/test-agents
- Playwright MCP & CLI: https://github.com/microsoft/playwright-mcp and https://github.com/microsoft/playwright-cli
