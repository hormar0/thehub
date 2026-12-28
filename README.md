# The Hub — AI Project Planner

> **Plan smarter. Execute faster. Achieve more.**

The Hub is an AI-enabled program control center for program managers leading business transformation, brownfield projects, system implementations, and product launches. It turns broad goals into structured projects, clear deliverables, actionable milestones, and measurable progress—bringing human creativity, structured planning, and Mistral-grounded AI support into one practical system.

## What The Hub helps you do

- **Define goals.** Turn broad ideas into specific, achievable objectives and organize them into programs, projects, workstreams, and WBS elements.
- **Plan deliverables and milestones.** Build milestone-based plans with program roadmaps, SAP Activate phase bars, calendars, Gantt views, and a deliverables register.
- **Create action plans.** Break complex work into manageable deliverables and work items with priorities, dependencies, tags, and Kanban boards.
- **Prioritize smarter.** Use program KPIs, RAG status, progress indicators, and evidence-based gate readiness to focus on what matters most.
- **Plan with AI.** Use **Ask The Hub** for Mistral-grounded brainstorming, problem-solving, and decision support, with an AI agents registry and Le Chat export.
- **Track progress.** Monitor milestones, deadlines, deliverables, project health, and overall program status from the dashboard.
- **Identify risks and solutions.** Anticipate challenges and coordinate responses through the RAID ledger, gate conditions, and decision records.
- **Review and optimize.** Use gate reports, briefing packs, dashboards, and decision history to reflect on results and improve future plans.

## A clear decision framework

The Hub connects **gate decisions**, **evidence contracts**, **conditions**, and **MRF-computed readiness** so program managers can see what is required, what is verified, and whether a project is ready to proceed. The decisions and conditions ledger keeps the rationale and follow-up actions visible.

## Time, budget, and expenses

Time reporting aligns with the project and deliverable structure, using weekly grids, draft, submission, and approval workflows, and monthly budget tracking. Expenses are managed separately and can be printed as an invoice-appendix report.

## Run The Hub

The backend uses Python stdlib and SQLite; the React UI lives in `ui/`.

### Start the backend

```bash
python3 app/server.py
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). The SQLite database is created and seeded on first run.

### Develop the React UI

```bash
cd ui
npm install
npm run dev
```

The Vite dev server proxies API requests to the backend on port 8080.

### Build the production UI

```bash
cd ui
npm run build
cd ..
python3 app/server.py
```

The backend serves `ui/dist` when the production build is available.

## Documentation

- [Project context](PROJECT_CONTEXT.md) — architecture, runtime, and working agreements.
- [Complete scope](SCOPE.md) — modules, functions, and system rules.
- [Backend and installation](app/README.md) — installation, updates, configuration, and backend views.
- [Time reporting](VIBES_TIMEREPORTING.md) — time-entry model, API, and UI behavior.
