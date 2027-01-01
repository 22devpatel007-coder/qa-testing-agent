# Verified Locators: todomvc

| Element | Locator | Notes |
| :--- | :--- | :--- |
| New todo input | `page.getByPlaceholder('What needs to be done?')` | Stable |
| Todo items | `page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Toggle Todo' }) })` | Excludes footer filter listitems |
| Toggle checkbox | `item.getByRole('checkbox', { name: 'Toggle Todo' })` | Stable |
| Edit textbox | `page.getByRole('textbox', { name: 'Edit' })` | Locate from `page` after double-clicking item (checkbox hidden in edit mode) |
| Delete button | `item.getByRole('button', { name: 'Delete' })` | Hover item before clicking |
| Filter links | `page.getByRole('link', { name: 'All' \| 'Active' \| 'Completed', exact: true })` | Stable |
| Clear completed | `page.getByRole('button', { name: 'Clear completed' })` | Visible when >= 1 completed |
| Remaining counter | `page.getByText(/\b\d+\s+items?\s+left\b/)` | Handles singular/plural |
