# The Hub — complete scope document

For any new chat: read `PROJECT_CONTEXT.md`, `CHAT_MEMORY.md`, `VIBES_TIMEREPORTING.md`, and this file. Repo `hormar0/thehub`, PR #1, branch `vibe/milestone-hub-c4557a`. One app: Python backend `app/` on port **8080** + React UI `ui/` (served from `ui/dist` when built). Current version **v34.10** (tags v0.1…v34.10). Tablet update: `update`.

## Architecture
- `app/server.py` — stdlib HTTP server + JSON API + static serving (serves `ui/dist` if built, else `app/static/index.html` with no-store). Migrations run on every start.
- `app/schema.py` — SQLite schema + seed (14 projects, gates M/C/E, deliverables, decisions, RAID, users, workstreams, agents, time entries, expenses, time reports, org, SAP phase bars).
- `app/static/index.html` — classic single-page UI (fallback).
- `ui/` — Vite+React+TS+Tailwind redesign (KPI lobby, List/Timeline/Board/Dashboard, drawer, modals), hydrates from `/api/*`, seed fallback, error log plugin.
- `update.sh` / `install.sh` / `install-pack.sh` — tablet pull/restart, version print (`git describe --tags`), kills stale vite, installs `~/bin/update`.

## Functions / modules
1. **Dashboard (home)**: program KPIs (readiness %, open risks, RAID, conditions, decisions, blocked), vertical RAG light, projects swimlane table (description, completion bar, RAG/time/quality/cost/trend, dates, PM), Ask-The-Hub chat (Mistral AI with authenticated live SQLite context).
2. **Program roadmap**: phase bands (5 program phases, draggable) + month-ruler timeline, one swimlane per project with 7 SAP Activate phase bars each (Discover…Closed; colors: done dark blue, current gradient, future light, Closed grey; draggable/resizable), gates row, project name click → detail.
3. **Projects tab + detail/charter page**: swimlane table; detail has scope/description/PM (user dropdown)/time/quality/cost/trend editors with Save, Teams link, Visio-style org chart (PM top, staff sides, streams bottom, elbow SVG lines, touch-drag saved positions), deliverables, WBS, hours.
4. **Gates**: gate decisions with evidence contracts + conditions, MRF-computed readiness (verified/stale/unmeasured → score/band/outcome), gate reports (`/report/<id>`), briefing pack.
5. **Work**: deliverables register (grades, evidence, dependencies, priority, tags, states), Kanban with drag-and-drop custom columns, planning/calendar.
6. **Decisions & conditions ledger, RAID** (live picture).
7. **Time Reports** (two-level): overview table (period, ID, worker, contract, reported, remaining/budget, Approved/Draft badges, draft counter, +New report) → report detail weekly inline grid (visible input cells, plain hours, h Xm, Today/←/→, Summary row, yellow "Save and go to overview"). Summary KPIs incl. **monthly budget** (Settings → Time reporting) and period label setting (ISO week number or date range).
8. **Expenses** (separate): entries (date/project/category/amount/currency/description), category KPIs, printable expense report as invoice appendix.
9. **Agents registry** + Mistral connection + Le Chat export; task-app sends (Google Tasks/To Do/Todoist); share links; Excel import (`app/import_files.py` for Deliverables Master/Decision Register/Risk Register).
10. **Error log**: `/api/errors` + `/api/errors/log`, records **device** (UA/screen), optional Google Drive sync; UI-side logs also to `ui/logs/error-log.jsonl` in dev.
11. **Settings**: modules toggles, users, Mistral, task apps, My tabs (localStorage), Time reporting (monthly budget, period label).
12. **Versioning**: git tags v0.1… on each release; `/api/version`; header shows it; `update` prints it in Termux.

## Rules (from CHAT_MEMORY.md)
- Update command in its own fenced block: `update`. Always state the version number in text.
- No images in chat — use DOM dumps/descriptions for UI bugs.
- Never put executable JS inside template literals; declare vars before use.
- Verify: `node --check`/`tsc --noEmit`/`vite build` for UI, `ast.parse` + boot + endpoint smoke test for backend.
