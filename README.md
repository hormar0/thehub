# The Hub — The Milestone Hub

A modern Project & Milestone Portfolio Management workspace: an executive exception lobby, four synchronized views (List, Timeline, Board, Dashboard), a risk Kanban, time reporting, and a rich slide-out initiative drawer with inline milestone management.

## Stack

- Vite + React 18 + TypeScript (strict)
- Tailwind CSS 3 + Lucide icons
- State: React context + reducer, persisted to `localStorage` (versioned schema, seeded with realistic data on first run)
- Charts: hand-rolled SVG (donut + stacked bars), no chart dependency

## Run

```bash
npm install
npm run dev        # start dev server
npm run typecheck  # strict TypeScript check
npm run build      # production build
```

## Features

- **Exception lobby:** 4 clickable KPI cards (Total / On Track / At Risk / Off Track) that filter every view in one click.
- **Views:** List (operational table with inline RAG popover), Timeline (6-month roadmap with today line, RAG-tinted bars and milestone diamonds), Board (drag-and-drop Kanban by lifecycle stage), Dashboard (health donut, milestones-by-month stacked bars, workstream load, upcoming stage gates).
- **Risk Board:** drag-and-drop Kanban (Open / Mitigating / Accepted / Closed) with severity, linked initiative, owner, mitigation and review date; add-risk modal.
- **Time Reporting:** log-time form, total/week/month KPIs, hours-by-week and hours-by-initiative charts, filterable entries table.
- **Detail drawer:** 540px slide-out with editable title, RAG/stage selectors, metadata fieldset, interactive milestone grid (toggle/add/delete) and a status update composer + activity feed.
- **Filters:** global search (⌘K), portfolio/workstream/priority/owner dropdowns, saved views in the sidebar.
- **Version handling:** `APP_VERSION` + build mode (dev/production) shown in the sidebar footer; persisted state carries a schema `version` with migration from the legacy v1 format (and a logged fallback if a newer schema is found).
- **Error handling & server-side error log:** global `error` / `unhandledrejection` capture, a React error boundary with a recovery screen, and storage failures logged too. Every error is POSTed to the Vite dev/preview server, which appends it as a JSON line to **`logs/error-log.jsonl`** in the project root — a plain file you can read directly, no UI needed.

## Accessing the error log

The log is a file on disk, written by the dev/preview server:

```bash
# from Termux, while the app is being served:
tail -f ~/thehub/logs/error-log.jsonl     # live stream
cat ~/thehub/logs/error-log.jsonl          # full log
jq . ~/thehub/logs/error-log.jsonl         # pretty-print (if jq installed)
```

Each line is one JSON entry with timestamp, source (`window` / `unhandledrejection` / `errorboundary` / `storage`), message, full stack, component stack, app version, dev/prod mode, user agent, and the server receive time. A localStorage ring buffer (last 100 entries) is kept as a fallback when the server endpoint is unreachable (e.g. static hosting).
