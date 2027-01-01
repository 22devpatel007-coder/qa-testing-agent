# Test Notes: TodoMVC Management (Real-Website Proof)

- **Site:** `todomvc`
- **Target URL:** `https://demo.playwright.dev/todomvc/` (`BASE_URL_DEMO`, `env-guard`: `ALLOW [demo/write]`)
- **Environment:** `demo` (no secrets required)
- **Date:** `2027-01-01`
- **Generated Files:**
  - `examples/todomvc-proof/pages/TodoPage.js`
  - `examples/todomvc-proof/tests/todomvc.spec.js`
  - `examples/todomvc-proof/playwright.config.js`

## Acceptance-Criteria Traceability

| ID | Scenario | Status | Spec Reference | Console / API Errors |
| :--- | :--- | :--- | :--- | :--- |
| S1 | Positive: add unique todo items and update counter | PASS (974ms) | `examples/todomvc-proof/tests/todomvc.spec.js:11` | 1x console 404 on page load (static asset, e.g. favicon) |
| S2 | Positive: complete a todo and filter Active vs Completed | PASS (1.0s) | `examples/todomvc-proof/tests/todomvc.spec.js:26` | Same initial load 404 |
| S3 | Negative: ignore empty and whitespace-only todos | PASS (736ms) | `examples/todomvc-proof/tests/todomvc.spec.js:50` | Same initial load 404 |
| S4 | Edge: edit an existing todo on double-click | PASS (803ms) *after 1 bug-safe locator heal* | `examples/todomvc-proof/tests/todomvc.spec.js:61` | Same initial load 404 |
| S5 | Edge: persist todos across page reload | PASS (822ms) | `examples/todomvc-proof/tests/todomvc.spec.js:74` | Same initial load 404 |
| S6 | Edge: delete a todo and clear completed items | PASS (1.0s) | `examples/todomvc-proof/tests/todomvc.spec.js:88` | Same initial load 404 |

## Verified Locators

| Element | Recommended Locator | Notes |
| :--- | :--- | :--- |
| New todo input | `page.getByPlaceholder('What needs to be done?')` | Stable |
| Todo items | `page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Toggle Todo' }) })` | Excludes footer filter listitems |
| Toggle checkbox | `item.getByRole('checkbox', { name: 'Toggle Todo' })` | Hidden while editing item |
| Edit textbox | `page.getByRole('textbox', { name: 'Edit' })` | Must locate from `page` (not filtered `item`) after dblclick |
| Delete button | `item.getByRole('button', { name: 'Delete' })` | Hover item first |
| Filter links | `page.getByRole('link', { name: 'All' \| 'Active' \| 'Completed', exact: true })` | Stable |
| Clear completed | `page.getByRole('button', { name: 'Clear completed' })` | Visible when >= 1 completed |
| Remaining counter | `page.getByText(/\b\d+\s+items?\s+left\b/)` | Handles singular/plural |

## Console & Network Errors Observed

- Console error on initial load: `"Failed to load resource: the server responded with a status of 404 ()"` (non-blocking demo site resource; no `>=400` API requests during interactions).

## Bug-Safe Healer Loop Log

- **Run 1:** 5 passed, 1 failed (`S4`). Cause: while editing a todo, TodoMVC hides the `Toggle Todo` checkbox inside the editing `listitem`, so `item.getByRole('textbox', { name: 'Edit' })` stopped matching the checkbox-filtered locator.
- **Fix:** Changed only the locator in `TodoPage.editTodo()` to `this.page.getByRole('textbox', { name: 'Edit' })`. Zero assertions touched.
- **Guardrails:** `check-diff.js` -> `PASS healer diff`; `check-spec.js` -> `PASS` on all files.
- **Run 2:** `6 passed (6.6s)`.

## Saved Self-Learning Lessons (`memory/sites/todomvc/lessons.md`)

1. Scope todo items with `filter({ has: page.getByRole('checkbox', { name: 'Toggle Todo' }) })` because footer filter links are also listitems.
2. Hover over a todo listitem before clicking its Delete button because Delete is revealed on hover.
3. In edit mode, TodoMVC hides the `'Toggle Todo'` checkbox inside the editing listitem; locate the edit input via `page.getByRole('textbox', { name: 'Edit' })`.
