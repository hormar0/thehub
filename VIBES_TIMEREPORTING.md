# Vibes handoff — Time Reporting module

For any new chat: read this before touching the Time page. Repo `hormar0/thehub`, branch `vibe/milestone-hub-c4557a`, PR #1.

## What it is
Week-grid timesheet (Harvest-style): rows = projects, columns = Mon–Sun, cells hold h:mm. Plus summary KPIs, weekly submit workflow, monthly budget, and a separate Expenses module.

## Data model
- `time_entries(id, deliverable_id NULL-able, owner, hours REAL, week (Mon ISO), project_id, day ISO, note)`
- `week_status(owner, week, status)` — draft | submitted | approved
- `expenses(id, owner, date, project_id, category, amount, currency, description)`
- `app_settings(key, value)` — keys: `time_budget_monthly_hours`, `time_period_label` ('week'|'date')

## API
- `GET /api/timereport` → entries, by_owner, by_project, week_status
- `POST /api/timereport/add` {deliverable_id, owner, hours (plain number), week, project_id, day, note}
- `POST /api/timereport/delete` {id}; `POST /api/timereport/weekstatus` {owner, week, status}
- `GET/POST /api/expenses`, `/api/expenses/add`, `/api/expenses/delete`
- `GET /api/settings`, `POST /api/settings/set` {key, value}

## UI behavior (do not regress)
- Day cells contain a visible `<input class="tsinp">` upfront — type `7` for 7 hours, Enter or change saves; editing a cell deletes that cell's old entries first (overwrite semantics).
- Header: status tabs, ←/→ week pager, period label (ISO week number or date range per settings), Day/Week/Calendar selector, "as <owner>" picker.
- Buttons: + Add row (modal: project dropdown + optional stream dropdown), Save (draft), Submit week for approval.
- Summary cards: this week (owner), all-time all users, projects with hours, monthly budget, month usage.
- Never use `prompt()`/popups on this page — inline only.

## Gotchas
- The `.tsinp` binding MUST be after the template literal, not inside it (was a bug: rendered as text).
- `owner` must be declared before use in renderTimeReport (TDZ crash bug).
- `/timereport/add` needs 8 bindings incl. note; `import uuid` required for expenses.
- index.html is served no-store — after `bash ~/thehub/update.sh` the fresh UI loads without manual cache clear.
