# The Hub (The Milestone Hub)

**What it does:** a zero-dependency program control center for project & milestone portfolio management — program roadmap with per-project SAP Activate phase bars, gate decisions with evidence-based (MRF) readiness, deliverables register/kanban, two-level time reports with inline day cells + monthly budget, expenses with invoice-appendix report, project charter pages with draggable org charts, decisions/RAID ledger, Mistral-grounded "Ask The Hub" chat, and an error log that records the device. Runs on a tablet (Termux) at **http://127.0.0.1:8080**.

**Where all the info lives:** this repository, `hormar0/thehub`, branch `vibe/milestone-hub-c4557a`, PR #1. A new chat should read, in order: `PROJECT_CONTEXT.md` → `SCOPE.md` → `CHAT_MEMORY.md` → `VIBES_TIMEREPORTING.md`. Tablet update command: `update`. Current version: **v1.4** (git tags v0.1…v1.4).

# thehub
# UI redesign (PR #2, merged)
The Vite+React redesign lives in `ui/`. Dev: `cd ui && npm install && npm run dev` (proxies /api to the Python backend on 8080). Production: `npm run build`, then server.py serves `ui/dist` on 8080.
