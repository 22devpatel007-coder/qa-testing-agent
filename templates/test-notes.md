# Test Notes: <Feature Name>

- **Site:** `<site-slug>`
- **Approved Plan:** `<path-to-plan>` (`v<N>`)
- **Environment:** `<dev | stage | demo>` (no secrets)
- **Date:** `<YYYY-MM-DD>`
- **Generated Files:** `<page-object-path>`, `<spec-path>`

## Acceptance-Criteria Traceability

| ID | Scenario | Status | Spec Reference | Console / API Errors |
| :--- | :--- | :--- | :--- | :--- |
| S1 | ... | PASS / FAIL / BUG / NOT TESTED | `<spec-file>:L<line>` | None |

## Verified Locators

| Element | Recommended Locator | Notes |
| :--- | :--- | :--- |
| ... | `page.getByRole('...', { name: '...' })` | Stable |

## Console & Network Errors Observed

- None (or list JS errors, uncaught exceptions, and `4xx`/`5xx` URLs + status codes)

## Confirmed Bugs

- None (or list steps to reproduce, expected vs actual, and screenshot path)

## Proposed Lessons (Pending User `save` Approval)

1. ...

## Gate #2 Confirmation Prompt (Before Writing Playwright Code)

Reply with:
- `write` / `generate` / `code` / `yes` / `approve` to lock these Test Notes and generate Playwright test code
- Any edits or feedback to re-test / update these notes
- `notes-only` / `done` / `cancel` to keep these Test Notes without writing Playwright code
