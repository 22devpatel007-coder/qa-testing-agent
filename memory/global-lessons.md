# Global Playwright QA Lessons

Active universal lessons that apply to **all websites**. Keep concise (max 40 rules). Outdated rules move to archive rather than being silently deleted.

- [2027-01-01] Prefer `getByRole` > `getByLabel` > `getByPlaceholder` > `getByTestId` over CSS chains or XPath.
- [2027-01-01] Use web-first auto-retrying assertions (`await expect(locator).toBeVisible()`) instead of `page.waitForTimeout(...)`.
- [2027-01-01] Attach `console` error, `pageerror`, and `response.status() >= 400` listeners during exploration to catch silent bugs.
- [2027-01-01] Generate unique test data per run (e.g., `[AUTO-TEST]-<timestamp>`) so parallel and repeated runs never collide.
- [2027-01-01] Never weaken assertions or add `test.skip()` when healing a failing test — report real behavior mismatches as bugs.
