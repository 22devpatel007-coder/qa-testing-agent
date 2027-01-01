# GitHub Copilot Instructions

Follow all rules and guardrails in [`AGENTS.md`](../AGENTS.md) and the workflow in [`skills/qa-feature/SKILL.md`](../skills/qa-feature/SKILL.md).

Key reminders:
- Produce **Playwright test code files only** — never create or edit CI/CD workflow files.
- Always run **both confirmation gates**: **Gate #1** before launching a browser (`test` / `go` / `run` / `yes` / `approve`), and **Gate #2** after Test Notes before writing Playwright code (`write` / `generate` / `code` / `yes` / `approve`).
- Run deterministic guardrail scripts (`scripts/check-spec.js`, `scripts/env-guard.js`, `scripts/check-diff.js`, `scripts/memory-check.js`) before finalizing output.
