# Active Lessons: todomvc

Active site-specific learnings (max 40). Old/outdated entries move to `archive/lessons-archive.md`.

- [2027-01-01] Scope todo items with filter({ has: page.getByRole('checkbox', { name: 'Toggle Todo' }) }) because footer filter links are also listitems.
- [2027-01-01] Hover over a todo listitem before clicking its Delete button because Delete is revealed on hover.
- [2027-01-01] In edit mode, TodoMVC hides the 'Toggle Todo' checkbox inside the editing listitem; locate the edit input via page.getByRole('textbox', { name: 'Edit' }).
