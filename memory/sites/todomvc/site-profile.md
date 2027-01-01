# Site Profile: todomvc

- **URL Env Variable:** `BASE_URL_DEMO` (official Playwright demo app)
- **Language / Module:** `JavaScript (CommonJS)`
- **Test Framework:** `Playwright Test`
- **Specs Folder:** `examples/todomvc-proof/tests/`
- **Page Objects Folder:** `examples/todomvc-proof/pages/`
- **Shared Helpers / Seed:** None required (no login)
- **Project Rules Docs:** `AGENTS.md`, `skills/qa-feature/SKILL.md`
- **Auth Flow:** `none`
- **Safe Non-Prod Default:** `demo`
- **Notes / Quirks:** Persists todos in browser `localStorage`; footer filter links (`All`, `Active`, `Completed`) are also `listitem` elements.
