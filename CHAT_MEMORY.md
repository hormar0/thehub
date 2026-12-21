# Chat memory — The Hub working session (PR #1, branch vibe/milestone-hub-c4557a)

Read this together with PROJECT_CONTEXT.md. New chats: "use repo hormar0/thehub, branch vibe/milestone-hub-c4557a, PR #1, read PROJECT_CONTEXT.md and CHAT_MEMORY.md".

## Session rules (user preferences)
- MERGE: PR #2 (Vite/React redesign) was merged INTO PR #1 under `ui/`. One app now: Python backend (app/, port 8080) + React UI (ui/). Dev: `cd ui && npm run dev` (proxies /api to 8080). Production: `cd ui && npm run build` then server.py serves ui/dist on 8080. The redesign's views still use seed data (src/data/seed.ts + store) — wiring them to the real API via ui/src/lib/api.ts is the next task. PR #2 branch can be closed.
- VERSIONING: every meaningful shipped change gets a git tag `v0.1`, `v0.2`, … pushed to origin. Current: v0.1.
- EXACT TEST ROUTINE: run `cd app && python3 test_hub.py` — boots its own server on :8099, runs 33 checks (auth, scoping, CRUD, history, all GET endpoints, 8h save), prints TOTAL/FAILS, exits non-zero on failure. ALWAYS run this before claiming anything works.
- UI DIALOG RULE: NEVER use native browser alert(), confirm(), or prompt() (or window.* equivalents) anywhere in thehub. Always use the reusable <Modal>, <ConfirmDialog>, <Toast> in ui/src/components/Dialog.tsx plus inline form validation styled to match ui/src/index.css.
- WORKING LOOP (anti-frustration rules):
  1. CONFIRM EVERY REQUEST as a BULLET POINT list (one bullet per item), and wait for the user's go-ahead when a request is ambiguous — do not guess.
  2. Do exactly what was asked, nothing extra (no unrequested fan-outs, theme changes, or refactors).
  3. TEST before reporting done: run the relevant checks (backend: boot + endpoint smoke; UI: tsc + vite build; scripts: bash -n) and paste the results.
  4. State the version number in every reply.
  5. If the user corrects something twice, stop and ask a clarifying question instead of trying a third variant.
- CONFIRM EVERY REQUEST as a BULLET POINT list (one bullet per requested item), e.g. "- You want the RP2 light theme". Then do exactly that, nothing else.
- CONFIRM EVERY REQUEST: before/while doing a task, explicitly confirm what the user asked for in your own words (e.g. "You want X, Y, Z — correct?"), and do exactly that, nothing else.
- VERSION IN REPLIES: always state the current version number in text (now: v0.8) alongside the update command.
- UPDATE COMMAND: the tablet command is just `update` (a `~/bin/update` wrapper installed by update.sh, PATH via .bashrc). Never tell the user to write `bash ~/thehub/update.sh` — but if a reply mentions the update command, put it in its own fenced block: `update`.
- The update command is ALWAYS in its own fenced code block: `bash ~/thehub/update.sh`
- This chat cannot receive images — screenshots never arrive. To locate UI bugs, ask the user for element `outerHTML`, a DOM dump, or a precise position description (another assistant with image access can help identify elements; paste its findings here).
- Server must serve index.html with Cache-Control: no-store (tablet caches aggressively).

## What was built/fixed this session
- Timesheet rebuilt to spec: status tabs, ←/→ period pager, Day/Week/Calendar selector, week grid rows=projects × day columns, h:mm cells with inline input boxes visible upfront (type plain hours like `7`, Enter/blur saves, editing overwrites cell), row/day/grand totals, + Add row modal with project + stream dropdowns, Save draft / Submit week for approval, week_status table.
- Fixed backend bugs found by live testing: `_send` NameError on no-cache header, timereport/add binding count (note column), missing `import uuid`, TDZ crash in renderTimeReport (owner used before declaration), .tsinp binding accidentally inside HTML template literal.
- Roadmap: one movable bar per SAP Activate phase per project (project_sap_phases, 7 phases incl. Closed; Closed bar grey), colors: completed dark blue #1e3a6e, current gradient, future light blue; month-ruler timeline header (no dates); swimlane lane per project restored; big `.panel` wrapper box removed from timeline; SAP bars fill the 120px lanes (top/bottom 12px, centered wrapping labels); project name on roadmap clickable → project detail.
- Main page + Projects tab: same swimlane table per project — description, completion % bar (verified deliverables), RAG, Time, Quality, Cost, Trend (▲/▶/▼), start/end, PM. Charter page edits all fields; PM is a user dropdown; Save button; Teams link; hours KPI removed from detail page.
- Org chart on project detail: Visio-style — PM top-center, staff left/right, streams bottom row, right-angle elbow SVG connectors, touch-draggable boxes with saved x/y, role (pm/staff/stream).
- Time summary KPIs: week hours, all-time, projects count, monthly budget + usage. Settings → Time reporting: monthly budget (hours), period label = ISO week number or date range.
- Expenses module (☰ → Work → Expenses): entries with date/project/category/amount/currency/description, category KPIs, "Expense report (invoice appendix)" printable grouped by project.
- Docs: PROJECT_CONTEXT.md (repo/branch/PR/how to continue/URLs/commands), LAUREL_TIMEREPORTING.md (benchmark + mapping).

## Known gotchas
- Another session also pushes to the same branch — always `git fetch` + rebase before pushing.
- When editing index.html, never put executable JS inside the backtick template literal — it renders as text.
- Always verify: `node --check` on extracted script, ast.parse on Python, boot server and hit endpoints.
