# GitHub Copilot Instructions

Follow all rules and guardrails in [`AGENTS.md`](../AGENTS.md) and the workflow in [`skills/qa-feature/SKILL.md`](../skills/qa-feature/SKILL.md).

Key reminders:
- Produce **Playwright test code files only** — never create or edit CI/CD workflow files.
- Always run the **Human Confirmation Loop** and wait for explicit approval (`test` / `go` / `run` / `yes` / `approve`) before launching a browser or writing specs.
- Run deterministic guardrail scripts (`scripts/check-spec.js`, `scripts/env-guard.js`, `scripts/check-diff.js`, `scripts/memory-check.js`) before finalizing output.
