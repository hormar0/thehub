# The Hub — The Milestone Hub

A modern Project & Milestone Portfolio Management workspace: an executive exception lobby, four synchronized views (List, Timeline, Board, Dashboard), and a rich slide-out initiative drawer with inline milestone management.

## Stack

- Vite + React 18 + TypeScript (strict)
- Tailwind CSS 3 + Lucide icons
- State: React context + reducer, persisted to `localStorage` (seeded with 8 realistic initiatives on first run)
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
- **Detail drawer:** 540px slide-out with editable title, RAG/stage selectors, Acumatica-style metadata fieldset, interactive milestone grid (toggle/add/delete) and an Asana-style status update composer + activity feed.
- **Filters:** global search (⌘K), portfolio/workstream/priority/owner dropdowns, saved views in the sidebar.
