# Test Plan: <Feature Name>

- **Site:** `<site-slug>`
- **Environment:** `<dev | stage | demo>` (URL via `process.env.<BASE_URL_VAR>`)
- **Version:** `v1`
- **Status:** `awaiting_confirmation` (`draft` | `awaiting_confirmation` | `approved` | `cancelled`)

## Scenarios

| ID | Type | Scenario | Test Data (placeholders) | Expected Result |
| :--- | :--- | :--- | :--- | :--- |
| S1 | Positive | ... | `{{TEST_EMAIL}}`, `[AUTO-TEST]-<ts>` | ... |
| S2 | Negative | ... | Invalid input | Validation error shown |
| S3 | Edge | ... | Empty / long / reload | ... |

## Changes in This Version

- `[Added]` Initial draft

## Confirmation Prompt

Reply with:
- Any edits or feedback to update this plan
- `undo` to revert to the previous version
- `cancel` to stop without opening a browser
- `test` (or `go` / `run` / `yes` / `approve`) to lock this plan and start Playwright
