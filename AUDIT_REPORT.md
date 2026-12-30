# The Hub — Complete Audit and Verification Report

- **Audit completed:** 2026-12-29T05:31:12.740Z
- **Branch:** `vibe/milestone-hub-c4557a`
- **Scope:** every `app/*.py` file and every `ui/src/**` file, plus build, dependency, test, delivery hygiene, Android `Download/thehub` export routing, database-driven navigation, and Roadmap layout/collision hardening
- **Result:** **ALL IDENTIFIED CRITICAL, HIGH, MEDIUM, AND LOW FINDINGS ARE FIXED**
- **Runtime stack:** Python 3 stdlib + SQLite; React 18 + TypeScript + Vite + Tailwind + `lucide-react`; no new runtime dependency

## Portal Account Menu, workspace plan, and account security — v34.7 (2026-12-30T02:30:22Z)

- **Workspace plan:** `app/schema.py` adds six `app_settings` defaults through additive `INSERT OR IGNORE` seeding only. Existing customized values survive restart. The live summary reports seats used from `users` and enabled module/agent counts, with missing-table/column guards. `GET /api/workspace-plan` requires authentication; `POST /api/workspace-plan` is admin-only and validates name, status, integer seats, billing cycle, and optional exact `YYYY-MM-DD` renewal dates.
- **Identity and password:** `GET /api/me` now returns only safe identity columns, all six normalized permissions, the five explicit user-type labels, live plan, and version. `POST /api/me/password` is self-service even for read-only roles, verifies the current PBKDF2 hash, requires six characters, and returns only `{ ok: true }`. No password or hash is returned by the new identity, plan, or password responses.
- **Account Menu:** the collapsed and expanded Sidebar avatar opens an accessible Portal popover with viewport-clamped positioning, outside-click/Escape/action close, identity and role badge, permission pills, live seat usage, plan status/cycle/renewal, and app version. Plan & Usage opens a Portal modal with live user/module/agent counts and an admin-only editor. Account & Security provides read-only profile details and a validated change-password form.
- **Navigation and session:** Display & Theme and admin-only Users & Roles use the existing `hub:open-settings` navigation. Log off calls `/api/logout`, clears the saved token, clears identity, and returns to `Login`. `hub:me-changed` refreshes identity without logout; a token-match guard prevents a pending refresh from restoring identity after logout. Sidebar remains `overflow-visible` with no vertical overflow classes.
- **Dependencies and data:** no package or runtime dependency was added, no native browser dialog is used, and no live `app/milestonehub.db` was read or modified. All mutation tests used isolated temporary databases.
- **Remote integration:** the release was rebased onto `612f106` and `d860223`, preserving the guarded `mokafor` migration and malformed-enrichment hardening. The only conflict was the schema import; both import sets were retained. The combined post-rebase backend suite passes **406/406**.

### v34.7 verification evidence

| Check | Result |
|---|---:|
| Isolated backend API suite | **406/406 PASS** |
| Static UI policy checks | **9/9 PASS; 0 native alert/confirm/prompt; 0 Sidebar vertical overflow classes** |
| Static governance + typecheck + build gate | **11/11 PASS** |
| TypeScript / Vite | **0 errors / 0 warnings; 1621 modules** |
| Node bundle + React SSR + live HTTP API crawler | **187/187 PASS** |
| React SSR at 1440×900 and 390×844 | **42/42 PASS; 0 exceptions/warnings** |
| Live crawler network | **0 failed 4xx/5xx requests; loopback only** |
| Python AST, Node syntax, and `git diff --check` | **PASS** |
| Real browser interaction and visual overflow metrics | **MANUAL_SPOTCHECK — not measured or inferred from SSR** |

## Customer RBAC and read-only UX — v34.6 (2026-12-30T01:48:56Z)

- **Observed origin:** `SettingsView.tsx` submitted `Enrich & Next` through `create(true)` to `POST /api/customers` with `auto_enrich=true`; it did not call `/api/customers/enrich`. The pre-fix denial came from `app/server.py:4537`. The normalized `POST /api/customers` guard is now at `app/server.py:4570`.
- **RBAC finding:** for the reported `mokafor` consultant with `can_manage_customers=0`, denial was correct. The primary defect was exposing mutation forms/actions without a permission gate. Latent inconsistencies were also fixed: raw route-specific checks, different error messages, nested/direct permission lookup, and truthy strings such as `"0"`/`"false"`. No global consultant grant was added and no live database was wiped or modified; the sandbox contained no `app/milestonehub.db`.
- **Backend:** `_can_manage_customer` now uses normalized direct/nested values and admin `role`/`user_type`. Customer create, enrich, refresh, status, logo, delete, and contact mutations share the actionable 403 message. Admin and `program_manager` defaults remain `1`; user add/update stores individual overrides as integer `0`/`1`. Hub-access grant/unlink remains admin-only.
- **Frontend:** Customers list, `CustomerSelect`, and `CustomerCardView` use the same `canManageCustomers` expression. Read-only users retain list/card viewing but see an explanatory frosted banner and no create, edit, enrich, logo, contact, archive/restore, or delete controls. Protected modals close if permission is revoked. This version has no separate `Save Notes` button; Notes is inside the gated `Edit Company Profile` modal.
- **Live refresh:** saving the current user in Settings dispatches `hub:me-changed`; `HubContext` re-fetches `/api/me`, and Settings reloads menu configuration without logout.

### v34.6 verification evidence

| Check | Result |
|---|---:|
| Isolated backend API suite | **378/378 PASS** |
| Static UI governance, typecheck, and build gate | **10/10 PASS** |
| TypeScript / Vite | **0 errors / 0 warnings; 1620 modules** |
| Node bundle + React SSR + live HTTP API crawler | **177/177 PASS** |
| React SSR at 1440×900 and 390×844 | **38/38 PASS; 0 exceptions/warnings** |
| Full nightly suite | **103 cases: 89 PASS, 0 FAIL, 0 BLOCKED, 14 MANUAL_SPOTCHECK** |
| Nightly backend / view contracts | **30/30 backend; 33 views + 5 role shells PASS** |
| Full nightly verdict | **NO-GO only for established P0 phone-browser spotchecks; 0 automated failures** |

## App Store redesign — v34.5 (2026-12-30T01:09:21Z)

- **Catalog:** 20 Hub modules/integrations plus all 38 canonical Implex agents. All 58 items have unique IDs, icon keys, frontend Lucide components, descriptions, cover photos, and gradient pairs. Every item includes a long description, publisher, pricing/ownership state, rating/usage metadata, What’s New, highlights, and three preview slides.
- **Photos:** all 59 distinct cover/screenshot-pool URLs returned HTTP 200 during the release check. Covers use `https://images.unsplash.com/photo-...`; no `source.unsplash.com` URL or invented photographer attribution is used.
- **Open routes fixed:** `status_reports→status_reports`, `roadmap→roadmap`, `time_reporting`/`timereport`/`gantt→time`, `resources`/`allocation→resources`, `gates_readiness→gates`, `decisions→ledger`, `risks`/`raid_decisions→raid`, `expenses→expenses`, `agents→app_store`, `kanban→program`, and `hub_files→files`. SAP Sync, Invoicing, Bookkeeping, Consolidation, and Project Accounting deliberately remain non-openable until a real destination exists.
- **Storefront/detail:** category and phase filter bars were removed. The unified responsive photo grid, dark-scrim featured hero, gradient fallbacks, full detail page, browser back/scroll restoration, snapping preview carousel, trust sheet, and live Run Agent console are implemented. Open, Buy, Request, Get, Enable, Disable, Pin to Sidebar, and Reset Photo use the new state-aware APIs; unavailable integrations never show a dead Open button.
- **Commerce and migration:** additive/idempotent metadata columns and `app_purchases` preserve enabled/owned/purchase state on restart. Admin purchase/Get and enable/disable synchronize menus; non-admin purchase creates an idempotent request. App Store itself cannot be disabled.
- **Hub Files:** a real metadata-only Files API/view and `files` ViewType were added. Its catalog entry is hidden and unpinned by default for all five roles and appears only when enabled/pinned through Role Menus or Pin to Sidebar.
- **Delivery:** the store is lazy-loaded to keep the production build below Vite’s chunk-warning threshold. Nightly QA and Agents JSON export remain available.

### v34.5 verification evidence

| Check | Result |
|---|---:|
| Isolated backend API suite | **364/364 PASS** |
| Static UI governance, typecheck, and build gate | **10/10 PASS** |
| TypeScript | **0 errors** |
| Vite production build | **0 warnings; 1620 modules; main 475.61 kB + store 54.16 kB** |
| Node bundle + React SSR + live HTTP API crawler | **174/174 PASS** |
| React SSR at 1440×900 and 390×844 | **38/38 PASS; 0 exceptions/warnings** |
| Full nightly suite | **103 cases: 89 PASS, 0 FAIL, 0 BLOCKED, 14 MANUAL_SPOTCHECK** |
| Nightly backend cases | **30/30 PASS** |
| Nightly FE-028 view/role contracts | **33 view API contracts + 5 role shells PASS** |
| Verified Unsplash pool | **59/59 HTTP 200** |
| Full nightly verdict | **NO-GO only because P0 FE-006/FE-008 require honest phone-browser spotchecks; 0 automated failures** |

## Previous full-audit baseline

| Check | Result |
|---|---:|
| TypeScript typecheck | **PASS — 0 errors** |
| Vite production build | **PASS — 0 warnings** |
| npm dependency audit | **PASS — 0 vulnerabilities** |
| Python compilation | **PASS** |
| Static UI policy rules | **7/7 PASS** |
| Isolated live API contract suite | **274/274 PASS** |
| Node bundle + React SSR + live HTTP UI fallback | **161/161 PASS** |
| React SSR renders at 1440×900 and 390×844 | **36/36 PASS** |
| Isolated Termux script simulations | **7/7 PASS** |
| Consecutive updater regression simulation | **5/5 PASS** |
| Export-directory unwritable-path fallback probe | **PASS** |
| Failed 4xx/5xx requests in UI crawler | **0** |
| React SSR exceptions / `console.error` / `console.warn` | **0 / 0 / 0** |
| `git diff --check` | **PASS** |
| Unresolved conflict markers | **0** |

## CRITICAL — all FIXED

- **C1 — Authentication and object-level time-report authorization gaps — FIXED.** All non-public API routes require a valid session. Time-report detail, history, linking, entries, cells, attachments, status, invoice, and deletion enforce ownership or admin. Viewer and `client_stakeholder` receive JSON 403 for Time Reporting reads and mutations. Legacy report linking now checks ownership, draft state, and program/contract linkage. Admin edits cannot create an entry owner/report-owner mismatch.
- **C2 — Password and secret exposure — FIXED.** `/api/users` and allocation user payloads use explicit non-secret columns. Passwords are PBKDF2 hashes; user creation and registration require an explicit password; reset tokens are single-use and sessions are revoked on reset. Existing blank passwords are not silently replaced. Only newly inserted demo seed accounts receive the configurable `HUB_BOOTSTRAP_PASSWORD` bootstrap credential. SMTP, settings, and Mistral secrets are masked, and masked placeholders cannot accidentally be saved as replacements.
- **C3 — SQL insert/update mismatches and invalid foreign keys — FIXED.** Agent and project inserts use explicit existing-column lists and matching values. Project creation validates program, phase, and entity, handles duplicate IDs with 409, and stores an empty entity as `NULL` rather than the invalid foreign key `""`.
- **C4 — Classic HTML/report/share XSS — FIXED.** Dynamic values are recursively escaped before HTML insertion; image URLs are allowlisted; error text uses `textContent`.
- **C5 — Static SPA fallback and cache behavior — FIXED.** Reset, report, and share routes are handled before the React fallback; static paths are containment-checked; `/` serves the built `index.html` with `Cache-Control: no-store`.
- **C6 — Non-idempotent/restart-breaking migrations — FIXED.** The conditional `time_entries` rebuild preserves nullable deliverable IDs and added columns. A restart-only customer-backfill crash caused by undefined `_hl` was replaced with `hashlib.md5(..., usedforsecurity=False)`. The test suite stops and restarts the real server on the same database and verifies persisted login.
- **C7 — Capability and role-menu bypasses — FIXED.** Program creation/update/delete/assignment/mapping requires the program-management capability; contract-program linking requires contract management. Viewer/client time access is denied server-side, not merely hidden. Sidebar no longer force-injects Roadmap or App Store when the current role hides them.
- **C8 — Atomic time-cell data loss — FIXED.** Replaced UI-side delete-before-validation behavior with `/api/timereport/set-cell`: one transaction validates session, capability, ownership, draft state, project, date range, rate type, and 0–24 hours before replacing a cell.
- **C9 — Vulnerable/exposed development tooling — FIXED.** Vite binds to `127.0.0.1`, not all interfaces. Compatible fixed releases are Vite `6.4.6` and PostCSS `8.5.35`; the existing React plugin supports Vite 6 and the current Node runtime satisfies its engine requirement. `npm audit` reports zero vulnerabilities.

## HIGH — all FIXED

- **H1 — Settings launcher was placeholder/incomplete — FIXED.** Settings renders full-width grouped tiles for Organization, Access & Navigation, and Display & System. Customers, Entities, Programs, Contracts, Mapping, Users & Roles, Role Menus & Sub-Menus, Display & Theme, Billing Defaults, and Mail SMTP open real API-backed screens. There is no second sidebar panel and no App Store tile inside Settings.
- **H2 — Role-menu administration and authorization — FIXED.** `/api/admin/role-menus` returns 403 for non-admin and 200 for admin. Both sidebar entries and Settings tiles are configurable per `user_type`, including visibility, order, and pinned state.
- **H3 — Program Overview was not a live first page — FIXED.** It uses `/api/me`, `/api/preferences`, and `/api/program-dashboard`; includes the daily Unsplash hero, real greeting, live status pill, and one customize menu. Widget visibility/order works. Exactly seven monochrome KPI groups are rendered; budget analysis and planned/actual-hours clutter were removed from both the UI and dashboard KPI payload. Program Phases links to the multi-year roadmap and project rows open `ProjectDashboardView`.
- **H4 — Roadmap was not a configurable graphical studio — FIXED.** The compact canvas is above the fold, with docked `xl` palette and Portal slide-over below `xl`. Start Year/Length drive the subtitle and layout. The top axis contains years only; the bottom contains Q1–Q4 only. Waves, standalone projects, milestones, go-lives, entity scopes, orthogonal SVG dependency arrows, and violation flags are supported. Auto-population now respects configured years, including a verified 2032–2033 case.
- **H5 — App Store catalog and agent execution — FIXED.** App Store is a separate role-aware sidebar view with all Hub modules and exactly 38 unique canonical Implex agents. Retired/`Copilot` names are absent. Every agent has trust-boundary and precondition data; install/uninstall authorization and live offline `Run Agent` work.
- **H6 — Time Reporting and Gantt contract gaps — FIXED.** Only user-created periods are returned, sorted current month first, past descending, future ascending. Bars expose live hours, fill, amount, and color state. Duration parsing accepts decimal/hour/minute forms and validates limits. Multi-report Invoice Basis sends and exports all selected reports with deduplicated IDs and stable entry keys.
- **H7 — Weekly Status Report copy/freezing defects — FIXED.** Creation always copies the exact previous ISO week, including 2020-W53 → 2021-W01. Overview sorting is newest ISO week first. Draft deliverables/RAID/RAG are live; Save freezes snapshots; saved-report edits return 409.
- **H8 — Display preferences did not persist completely — FIXED.** Light Frosted, Dark Liquid Glass, System Auto, six backgrounds, glass intensity, accent, widget configuration, and daily/custom Unsplash preferences persist through `/api/preferences`. Dark → Light round-trip is tested.
- **H9 — Global dialog/user-selector/action-bar policy violations — FIXED.** Native `alert`/`confirm`/`prompt` calls are absent. Modal, confirmation, toast, drawer, and row-action surfaces use Portals where required. Secondary actions are in 3-dot menus. Owner/worker/PM/lead/contact fields use `UserSelect`; admin-only inline creation requires a password.
- **H10 — CRUD and conflict handling gaps — FIXED.** Customers support two-field creation, optional offline-safe enrichment, update/archive/restore/delete. Entities support CRUD, cycle prevention, linked-move confirmation, and project moves with 409 conflicts. Contracts and Programs support create/read/update/status/delete flows. Program-project moves require confirmation and capability checks.

## MEDIUM — all FIXED

- **M1 — Legacy local-only portfolio views mutated unrelated React state — FIXED.** Removed `ListView`, `TimelineView`, `BoardView`, `DashboardView`, `RisksView`, `InitiativeDrawer`, `NewInitiativeModal`, `RiskModal`, `KpiLobby`, `TopBar`, and `ViewSwitcher`. The shared shell now exposes only real API-backed views and actual reducer state.
- **M2 — Resource rows and actions had accessibility/error-handling gaps — FIXED.** Desktop and mobile resource rows support Enter/Space and accessible names. Import/add/export failures are caught and displayed. Secondary actions moved into `RowActionMenu`; CSV object URLs are revoked; empty/loading states and tab pressed states are consistent.
- **M3 — Modal/menu keyboard and focus defects — FIXED.** `Modal` uses a Portal, Escape, focus trap, focus restoration, labelled close control, and sticky high-opacity header/footer. `RowActionMenu` clamps to the viewport and cleans up Escape/outside/scroll/resize listeners without action-array render loops.
- **M4 — Form and upload failure paths — FIXED.** Time cells save on blur/Enter, PDF maximum size comes from settings, zero-hour submission is prevented, SMTP masked passwords are preserved, and mutation failures render instead of becoming unhandled rejections.
- **M5 — Roadmap export diverged from the interactive canvas — FIXED.** Interactive and export rendering share `roadmapLayout.ts`; hardcoded 2025–2029 export years, duplicated track offsets, hidden legacy bars, and unchecked canvas operations were removed.
- **M6 — Chart/status export robustness — FIXED.** Canvas/null/object-URL handling, safe JSON-array parsing, export error reporting, and timer cleanup were added.
- **M7 — Variable API shapes and hook/listener leaks — FIXED.** `ModuleView` normalizes object-shaped readiness responses; Program Flow computes setup progress and handles evidence/loading safely; Kanban cleans up listeners and avoids dead stepper buttons.
- **M8 — Error reporting could leak stack/detail or omit authentication — FIXED.** ErrorBoundary no longer shows stale log paths or stack dumps; client error logs include `X-Auth-Token` and validate local entries.
- **M9 — Dark/mobile/focus polish was inconsistent — FIXED.** Scoped Light/Dark/System themes, high-opacity surfaces, dark input/badge/modal contrast, visible focus rings, reduced-motion rules, print rules, and mobile width containment are implemented.
- **M10 — Project and module loading states could render blank or fail silently — FIXED.** Project Dashboard, Projects, Resources, Decisions, Program Flow, Time Reporting, Status Reports, Roadmap, App Store, and Settings now have explicit loading/error/empty behavior and mutation error handling.

## LOW — all FIXED

- **L1 — Dead code and stale strings — FIXED.** Removed unused legacy components/exports/props/imports, leftover `console.log`/`console.debug`, placeholder module labels, stale hardcoded versions, and the unused `sqlite3` import. Package, `version.ts`, user-agent, and document versions align at `34.2.0`/`v34.2`.
- **L2 — Hook dependencies, timers, and stable keys — FIXED.** Hook dependency arrays were corrected; timer/listener cleanup was added; dynamic Gantt/invoice keys no longer rely solely on array position; fixed month choices use their actual values.
- **L3 — Button and accessible-name polish — FIXED.** All native buttons have explicit `type="button"`; icon/3-dot controls have accessible labels; clickable resource rows/cards are keyboard operable; popovers/modals/drawers support Escape; focus-visible styling is present.
- **L4 — Dynamic text and visual consistency — FIXED.** Roadmap subtitle/year layout share the same settings; loading spinners and empty states are shared; border radii/spacing and Dark Liquid Glass contrast were normalized; Gantt bars have visible entered/submitted/approved/invoiced/paid states.
- **L5 — Python hygiene — FIXED.** Query parsing uses `parse_qs(..., max_num_fields=50)` and excessive fields return JSON 400. No bare `except:` or deprecated `datetime.utcnow()` remains. Error handlers return JSON 400/401/403/404/409 as appropriate. Password columns are not serialized. Restart idempotency is tested.
- **L6 — Schema/default cleanup — FIXED.** New roadmap settings default to the current year rather than 2025; placeholder labels were replaced and existing placeholder labels migrate; roadmap auto-seed dates derive from configured settings.
- **L7 — Test harness weakness — FIXED.** API and UI tests use isolated temporary databases, dynamically allocated loopback ports, readiness checks, request timeouts, visible server logs on startup failure, and guaranteed process/temp cleanup. The UI runner uses ESM Vite and disabled discovery to avoid CJS/optimizer shutdown noise.
- **L8 — Repository hygiene — FIXED.** Resolved conflict markers in `ui/.gitignore`, removed duplicate ignore entries, excluded Python caches, fixed trailing whitespace, aligned stale document versions, and tracked rebuilt `ui/dist` assets because `update.sh` explicitly supports a committed-dist fallback.
- **L9 — Repeatable policy verification was missing — FIXED.** Added `scripts/check_ui_rules.py` and `scripts/test_ui_e2e.mjs`; both are executable with stdlib/existing dev dependencies only.

## Requested file coverage inventory

Every requested file was included in the audit. “Reviewed” below means no additional open finding remains after the fixes and final checks.

### Python

- `app/import_files.py` — **FIXED** unused import; compilation reviewed.
- `app/schema.py` — **FIXED** entities, roadmap defaults, labels, seed and migration findings above.
- `app/server.py` — **FIXED** authorization, CRUD, time, roadmap, dashboard, static, secret, and migration findings above.
- `app/test_hub.py` — **FIXED** isolated harness and expanded to 274 contract checks.

### Application root and state

- `ui/src/App.tsx` — **FIXED** real view shell and preference/session loading.
- `ui/src/index.css` — **FIXED** themes, contrast, responsive containment, focus, and motion.
- `ui/src/main.tsx` — **Reviewed** entry/import graph valid.
- `ui/src/types.ts` — **FIXED** actual view/session/state types only.
- `ui/src/utils.ts` — **FIXED** duration, array, class, and ISO-week helpers.
- `ui/src/version.ts` — **FIXED** version `34.2.0`.
- `ui/src/vite-env.d.ts` — **Reviewed** Vite types valid.
- `ui/src/store/HubContext.tsx` — **FIXED** actual navigation/project/sidebar state only.

### Shared components

- `ui/src/components/CopyChartButton.tsx` — **FIXED** export errors and timer cleanup.
- `ui/src/components/CustomerSelect.tsx` — **FIXED** API-backed creation and contact selection.
- `ui/src/components/Dialog.tsx` — **FIXED** Portal, focus, Escape, sticky surfaces, and toasts.
- `ui/src/components/ErrorBoundary.tsx` — **FIXED** safe fallback and stale messaging.
- `ui/src/components/Login.tsx` — **FIXED** accessible login/register/reset forms and credential handling.
- `ui/src/components/ModuleView.tsx` — **FIXED** API shape normalization and states.
- `ui/src/components/RowActionMenu.tsx` — **FIXED** Portal menu, positioning, keys, and listener cleanup.
- `ui/src/components/Sidebar.tsx` — **FIXED** role-aware zero-vertical-scroll navigation and More flyout.
- `ui/src/components/ui.tsx` — **FIXED** shared states, inputs, and keyboard-capable Card props.
- `ui/src/components/UserSelect.tsx` — **FIXED** accessible selector and admin-only secure creation.
- `ui/src/components/kanban/Kanban.tsx` — **FIXED** keyboard/accessibility behavior and listener cleanup.

### Feature views

- `ui/src/components/views/AppStoreView.tsx` — **FIXED** 38-agent catalog, filters, trust details, toggle, and run.
- `ui/src/components/views/DecisionsView.tsx` — **FIXED** Portal CRUD, selectors, menus, and errors.
- `ui/src/components/views/GanttOverview.tsx` — **FIXED** created-period ordering, live bars, filters, and stable keys.
- `ui/src/components/views/InvoiceBasisModal.tsx` — **FIXED** multi-report loading/send/export and stable entries.
- `ui/src/components/views/MailSettings.tsx` — **FIXED** masked SMTP secret handling and accessible fields.
- `ui/src/components/views/PeriodOverview.tsx` — **FIXED** Portal actions, settings-driven PDF limit, and submission errors.
- `ui/src/components/views/ProgramDashboard.tsx` — **FIXED** live hero, seven KPIs, widgets, phases, and project navigation.
- `ui/src/components/views/ProgramFlowView.tsx` — **FIXED** live flow, setup progress, evidence Portal, and hook safety.
- `ui/src/components/views/ProgramRoadmapView.tsx` — **FIXED** canvas-first dynamic roadmap and accessible palette/actions.
- `ui/src/components/views/ProjectDashboardView.tsx` — **FIXED** live project payload, editing, and states.
- `ui/src/components/views/ProjectsView.tsx` — **FIXED** live program/project rows and keyboard project opening.
- `ui/src/components/views/ResourcesView.tsx` — **FIXED** accessibility, menus, errors, exports, and empty/loading states.
- `ui/src/components/views/SettingsView.tsx` — **FIXED** complete grouped tile launcher and real sub-pages.
- `ui/src/components/views/StatusReportsView.tsx` — **FIXED** ISO copy/order, live/frozen RAG, save, and export menus.
- `ui/src/components/views/TimeView.tsx` — **FIXED** atomic cells, duration validation, Portal modals, and report states.

### Libraries

- `ui/src/lib/api.ts` — **Reviewed** token/error handling exercised by the live crawler.
- `ui/src/lib/chartExport.ts` — **FIXED** canvas and object-URL safety.
- `ui/src/lib/fileExport.ts` — **FIXED** centralized browser + `Download/thehub` saves for PNG, CSV, and JSON with exact-byte base64 handling and confirmation events.
- `ui/src/lib/errorLog.ts` — **FIXED** authenticated, validated error reporting.
- `ui/src/lib/preferences.ts` — **FIXED** persistent theme/background/glass/Unsplash application.
- `ui/src/lib/roadmapLayout.ts` — **FIXED** shared dynamic years, lanes, clamping, and orthogonal paths.
- `ui/src/lib/roadmapSlideExport.ts` — **FIXED** shared layout and canvas checks.
- `ui/src/lib/statusSlideExport.ts` — **FIXED** safe arrays and export error handling.

## PART 2 — bugs uncovered by automated verification and FIXED

1. **Fresh-database login regression:** newly seeded users had blank passwords. Fixed bootstrap handling only for newly inserted demo seeds; existing blank passwords and new user/register/reset flows were not weakened.
2. **Restart-only migration crash:** undefined `_hl` during customer backfill. Replaced with the stdlib `hashlib` reference and added a real restart test.
3. **Dashboard 500 during clutter removal:** a required table set was removed with dead budget/hours code. Restored the required set; final dashboard and filter checks pass.
4. **Dynamic roadmap project 409:** blank entity became an invalid foreign key. Fixed nullable handling and added program/phase/entity validation plus duplicate 409 tests.
5. **Time-report object-level gaps:** legacy linking lacked ownership checks and admin cell edits could mismatch owners. Fixed and added cross-owner/mismatch tests.
6. **Program-management capability bypass:** generic edit permission could alter program mappings. Added explicit capability checks and consultant 403 tests.
7. **Role-menu bypass:** Sidebar force-added Roadmap/App Store despite role configuration. Removed forced entries and added role-visibility tests.
8. **Dashboard contract clutter:** unused budget/hours fields remained in API payloads. Removed the fields and their dead queries; added contract assertions.
9. **Roadmap hardcoded auto-seed dates:** generated items ignored configured years. Derived dates from settings and added a 2032–2033 regression test.
10. **Resource UI low-severity gaps:** inaccessible clickable rows, silent request failures, uncaught actions, and standalone secondary buttons. Fixed all of them.
11. **UI test-runner noise:** Vite CJS deprecation and optimizer shutdown output. Switched to ESM entry and disabled discovery; final runner stderr is empty.
12. **Dependency advisories:** requested floors were installed, then current advisories showed newer fixes were required. Upgraded compatibly to Vite `6.4.6` and PostCSS `8.5.35`; audit is now zero.
13. **Repository metadata:** unresolved `.gitignore` conflict markers, stale versions, trailing whitespace, and missing committed dist assets. Fixed all of them.
14. **Test fixture correction:** the initial ISO boundary fixture used 2020-W52; 2020 correctly has W53. Corrected the fixture to 2020-W53 → 2021-W01 rather than changing valid application logic.

## Exact commands and evidence

### Static/build

```bash
cd /workspace/github__hormar0__thehub/ui
npm run typecheck
npm run build
npm audit --audit-level=high
```

- Typecheck: **PASS**, 0 TypeScript errors.
- Build: **PASS**, 0 Vite warnings; 1611 modules transformed.
- Built `dist/index.html`, `dist/assets/index-BJEQHzT2.js` (435.99 kB), and `dist/assets/index-DSPBenrX.css` (41.76 kB).
- Audit: **0 vulnerabilities**.

```bash
cd /workspace/github__hormar0__thehub
python3 -m py_compile app/server.py app/schema.py app/import_files.py app/test_hub.py scripts/check_ui_rules.py
python3 scripts/check_ui_rules.py
git diff --check
```

- Python compilation: **PASS**.
- Static UI rules: **7/7 PASS**:
  1. zero native `alert`/`confirm`/`prompt` calls;
  2. zero `Copilot` labels/catalog entries;
  3. zero standalone Archive/Copy PPT/Copy for PPT buttons;
  4. no Sidebar vertical-overflow classes;
  5. `Dialog.tsx` uses `createPortal`;
  6. zero leftover `console.log`/`console.debug`;
  7. zero buttons without explicit `type`.
- Diff whitespace/conflict check: **PASS**.

### Live API contract suite

```bash
cd /workspace/github__hormar0__thehub
python3 app/test_hub.py
```

**Result: `TOTAL 240  FAILS 0  []`.**

The suite starts a real `server.py` on a free loopback port with isolated temporary `HUB_DB_PATH` and mail outbox. Coverage includes:

- admin/consultant/viewer/client authentication, capabilities, object ownership, and JSON 401/403/400/404/409 behavior;
- Customers, Entities, Contracts, Programs, Mapping, validation, archiving, deletion, and conflict confirmation;
- Program and Project Dashboards, seven-KPI/no-clutter contract, and non-double-counted risk math;
- Roadmap settings, waves, standalone projects, milestones, go-lives, dependencies/violations, entity scopes, and dynamic years;
- atomic time cells, legacy-link ownership, created-period Gantt ordering, live hours, invoices, and multi-report Invoice Basis;
- Weekly Status auto-copy, ISO year boundary, newest-first order, live RAG, frozen snapshots, and saved-edit 409;
- Role Menus, role-specific sidebars, preferences, Light/Dark round-trip, and daily Unsplash;
- exactly 38 canonical agents, toggle 403/200, trust boundaries, and live offline agent execution;
- `/` built HTML with `Cache-Control: no-store`;
- bounded query parsing, password-column non-exposure, secret masking, and restart-safe migrations.

### UI fallback E2E

Browser availability inspection found **no Chromium/Chrome binary and no Playwright/Puppeteer package**. Therefore the permitted fallback ran, not a real interactive browser.

```bash
cd /workspace/github__hormar0__thehub
node --check scripts/test_ui_e2e.mjs
node scripts/test_ui_e2e.mjs
```

**Result: `TOTAL 143  PASS 143  FAILS 0`; empty stderr.**

The fallback:

- validates built JS syntax, CSS/JS assets, `index.html`, `no-store`, and the complete relative import graph;
- signs in as `areinhart` using a real session token against a temporary live server/database;
- executes initial API fetches for all 16 views, project/report/resource details, resource tabs, and all 10 Settings areas;
- validates every consumed JSON shape, exactly 38 agents, live agent run, roadmap years/quarters/SVG source contract, dashboard Unsplash hero, and Settings tile separation;
- executes the actual pure roadmap layout module against live API data and verifies dynamic year range, track assignment, clamping, and orthogonal paths;
- toggles Dark and back to Light through the real preferences API;
- server-renders all 16 views plus Sidebar and Login at both `1440×900` and `390×844`: **36/36 PASS**;
- records **0 failed 4xx/5xx requests**, **0 React SSR exceptions**, **0 `console.error`**, and **0 `console.warn`**;
- uses loopback only and cleans up the server and temporary database.

**Explicit limitation:** actual interactive browser clicking, browser `pageerror`, computed `document.documentElement.scrollWidth`, and computed sidebar `scrollHeight <= clientHeight + 2` were **NOT RUN**, because no headless browser exists in the container. The SSR width simulations and static containment checks are not represented as real browser layout measurements.

## PART 3 — Android `Download/thehub` export routing — all FIXED

1. **Central backend directory — FIXED.** `get_export_dir()` honors `HUB_EXPORT_DIR`, then `/sdcard/Download/thehub` when Android Download exists, then `app/exports`, with a writable temporary-directory last resort. Every candidate is created and probe-written; an invalid/unwritable candidate falls back safely.
2. **Safe file and backup APIs — FIXED.** `POST /api/exports/save-file` and the compatible `POST /api/export/save` alias require authentication and accept text or base64. Filenames reject `..` segments, normalize separators, sanitize to a basename, and verify `commonpath` containment. Invalid input returns JSON 400. `POST /api/exports/backup-db` is admin-only and uses SQLite online backup to `milestonehub_backup_YYYYMMDD_HHMMSS.db`; the live WAL database remains in `app/`.
3. **Backend-generated files — FIXED.** SMTP fallback writes `mail_outbox.log` in the export directory. Error-log sync keeps a local export before optional Google Drive upload. Test and E2E servers use isolated `HUB_EXPORT_DIR` directories.
4. **Every current UI download route — FIXED.** `ui/src/lib/fileExport.ts` is the only browser object-URL/download implementation. Roadmap PNG, status-slide PNG, dashboard/chart PNG and clipboard fallback, Resources CSV, Invoice Basis CSV, and the new App Store Agents JSON action all preserve the browser download and also save through `/api/exports/save-file`. The confirmed toast is exactly `Saved to Download/thehub/<filename>`; successful clipboard copies do not create duplicate file saves.
5. **Termux scripts — FIXED.** `update.sh`, `backup_errors.sh`, and `install.sh` use `$HOME/storage/shared/Download/thehub` with `/sdcard/Download/thehub` fallback and export `HUB_EXPORT_DIR`. The updater takes an online SQLite snapshot before fetch/checkout/pull and writes `backend_code.txt` plus `frontend_code.txt` directly into `HUB_OUT`. Error bundles and retention use `HUB_OUT`; the installer conditionally redirects `server.log` there. `audit.sh` is absent and was not invented.
6. **Zero dependencies — FIXED.** All new backend, script, and frontend behavior uses the existing Python stdlib/SQLite and React/TypeScript browser APIs.
7. **LOW — alternate script output paths and empty-crontab setup — FIXED.** `install-pack.sh` now redirects its server log through `HUB_OUT`; `backup_errors_github.sh` writes error logs and its temporary Git index under `HUB_OUT` and uses Git plumbing without a repository-local `errorlogs/` checkout; both `setup_error_backup*.sh` scripts place cron logs under `HUB_OUT`. Their empty-crontab filters now tolerate `grep` returning 1 so the initial entry is installed instead of being skipped under `set -e`.

### Export verification evidence (Part 3)

```bash
cd /workspace/github__hormar0__thehub
PYTHONDONTWRITEBYTECODE=1 python3 app/test_hub.py
python3 scripts/check_ui_rules.py
node scripts/test_ui_e2e.mjs
bash -n update.sh backup_errors.sh backup_errors_github.sh install.sh install-pack.sh setup_error_backup.sh setup_error_backup_github.sh
node --check scripts/test_ui_e2e.mjs
git diff --check
cd ui
npm run typecheck
npm run build
npm audit --audit-level=high
```

- API contract suite: **`TOTAL 250  FAILS 0  []`**. New checks cover save-file 401, authenticated viewer access, exact UTF-8 text and binary base64 writes, the singular alias, `../` rejection without an outside file, invalid/missing content 400, backup 403/200 with `PRAGMA integrity_check = ok`, and mail outbox placement.
- Static UI policy: **7/7 PASS**. TypeScript: **0 errors**. Vite: **0 warnings**, 1612 modules transformed. Latest assets: `index-CGXseifg.js` (436.64 kB) and `index-DSPBenrX.css` (41.76 kB). npm audit: **0 vulnerabilities**.
- UI fallback E2E: **`TOTAL 154  PASS 154  FAILS 0`**. New checks prove no UI download bypasses the shared helper, all PNG/CSV/JSON routes use it, the exact toast is present, live text/base64 files land in isolated `HUB_EXPORT_DIR`, agent JSON shape is valid, and the admin backup has a valid SQLite header. React SSR remains **36/36 PASS**, with zero failed crawler requests and zero SSR exceptions/`console.error`/`console.warn`.
- No headless browser is installed, so the permitted Node bundle + React SSR + live HTTP fallback ran again; interactive browser clicking and computed browser layout metrics are still not claimed.
- Isolated script simulations with stubbed Git/remote/upload/server/cron commands: **7/7 PASS** for updater backup + code bundles, Google Drive error bundle location/retention, installer log redirection, install-pack log redirection, both cron setup scripts (initial install + preservation), and GitHub error-backup local branch creation/update. The GitHub test verified local Git plumbing with push stubbed twice; no remote was created or contacted. No real pull, upload, cron change, or service restart occurred.
- A separate invalid-`HUB_EXPORT_DIR` probe confirmed safe fallback and a successful write inside the fallback directory. Shell syntax, Node syntax, and `git diff --check` all pass.

## PART 4 — Database-driven navigation and Roadmap collision fixes — all FIXED

1. **Canonical SQLite catalogs — FIXED.** Added additive `nav_catalog` and `settings_catalog` tables with exactly 15 canonical navigation views and 10 Settings tiles in three groups. `init_db()` seeds both catalogs and full `role_menu_configs` rows for all five user types with `INSERT OR IGNORE`; restart verification confirms counts remain 15/10/5.
2. **Runtime menu metadata — FIXED.** `GET /api/menu-config` now joins catalog metadata, role configuration, module state, permissions, and admin restrictions. Role save/reset operations update `role_menu_configs`; legacy `app_settings.sidebar_menu_config` is migrated once and removed. Sidebar and Settings rendering consume API labels, groups, subtitles, icons, ordering, and visibility rather than runtime Python/React metadata arrays.
3. **Consultant defaults and legacy migration — FIXED.** `admin`, `program_manager`, and `consultant` receive Roadmap, App Store, and Settings by default. Consultant also receives configurable Customers, Entities, Programs, Contracts, Mapping, and Display tiles. Migration deduplicates stored entries, removes legacy `dashboard`/`list`, preserves explicit visibility/pin states, adds required new entries, and is covered by a simulated legacy-database restart test.
4. **Single Hub navigation — FIXED.** The brand emblem navigates to `home` without a second Hub label. Exactly one Program Overview item remains, the separate bottom Settings button is removed, and both the dock and More flyout deduplicate API items by ID.
5. **Responsive Roadmap header — FIXED.** Removed header horizontal scrolling. The wrapping header keeps the title/subtitle, compact program selector, dynamic year-range pill, `Palette (<N>)`, and one `ActionMenu` visible from mobile through desktop widths.
6. **Dynamic, collision-free swimlanes — FIXED.** Replaced fixed track/lane offsets with interval-end row assignment and content-aware row heights. Wave height accounts for nested project and callout rows; standalone projects cannot share an overlapping interval row. Server-provided `lane_row`, `row_top`, `row_height`, `track_layout`, and `layout_height` drive both the interactive canvas and PNG/SVG export, with an equivalent frontend fallback. Empty tracks are exactly 84px and Q1–Q4 render beneath the final track.
7. **Real entity scopes — FIXED.** Added `project_entities` and idempotent starter links for PRJ-R1 → China Plant, PRJ-R2 → Gallin Plant, PRJ-R3 → Western Europe Market, and PRJ-R4 → North America Market. Wave cards and exports display the scopes. Project create, update, clear, and confirmed entity-move paths synchronize the primary join row so stale scopes cannot remain.

### Final v34.2 verification evidence

```bash
cd /workspace/github__hormar0__thehub
PYTHONDONTWRITEBYTECODE=1 python3 app/test_hub.py
PYTHONDONTWRITEBYTECODE=1 python3 scripts/check_ui_rules.py
node --check scripts/test_ui_e2e.mjs
PYTHONDONTWRITEBYTECODE=1 node scripts/test_ui_e2e.mjs
git diff --check
cd ui
npm run typecheck
npm run build
```

- API contract suite: **`TOTAL 274  FAILS 0  []`**. New checks cover all catalog/role seeds, consultant metadata and defaults, canonical menu uniqueness, legacy-key removal and migration, restart idempotency, starter entity scopes, Wave badges, combined item/bar collision detection, persisted lane rows, dynamic track metrics, empty-track height, post-edit collision freedom, and project entity-scope create/update/clear synchronization.
- UI fallback E2E: **`TOTAL 161  PASS 161  FAILS 0`**. This includes canonical menu/metadata contracts, dynamic Roadmap metrics and JavaScript collision checks, non-scrolling header source contracts, API-driven Settings metadata, Sidebar brand/duplicate checks, **36/36 React SSR renders** at 1440×900 and 390×844, zero failed crawler requests, and zero SSR exceptions/`console.error`/`console.warn`.
- Static UI policy: **7/7 PASS**. Node syntax and `git diff --check`: **PASS**.
- TypeScript: **0 errors**. Vite: **0 warnings**, 1612 modules transformed. Rebuilt tracked assets: `index-CKdN7paT.js` (437.02 kB) and `index-CsKKQLrx.css` (41.95 kB).
- No `app/milestonehub.db` live database file exists in this checkout, so the optional online-backup copy probe against a live DB was **NOT RUN**. Fresh-database, simulated legacy-migration, and same-database restart tests all passed instead; no live database was modified.
- No headless browser is installed. Actual interactive clicking, browser `pageerror`, computed `scrollWidth`, and computed sidebar `scrollHeight` remain **NOT RUN**; the permitted Node bundle + React SSR + live HTTP fallback passed and is not represented as a real browser layout measurement.

## PART 5 — Repeat-update tracked `ui/dist` failure — FIXED

- **M11 — A successful update caused the next update to abort — FIXED.** `update.sh` built into tracked `ui/dist` after pulling, leaving generated modifications and deletions that Git refused to overwrite on the next run. Before checkout/pull, the updater now preserves any pre-existing tracked or untracked `ui/dist` changes in a timestamped stash. After its own build, it restores the committed remote assets and removes only the build output created during that run. Other local paths are not stashed or cleaned.

### Updater regression evidence

```bash
cd /workspace/github__hormar0__thehub
bash -n update.sh
PYTHONDONTWRITEBYTECODE=1 python3 scripts/test_update_sh.py
PYTHONDONTWRITEBYTECODE=1 python3 scripts/check_ui_rules.py
git diff --check
```

- Updater simulation: **5/5 PASS** against an isolated temporary Git remote with stubbed npm/restart commands. The fixture first reproduced the blocked pull, then proved that the patched updater preserves pre-existing tracked and untracked assets in one stash, installs the remote tracked assets, cleans its own generated output, completes a second consecutive update without another stash or dirty `ui/dist`, and preserves unrelated local work.
- Shell syntax: **PASS**. Static UI policy remains **7/7 PASS**. `git diff --check`: **PASS**.
- The simulation uses no network, real service restart, real cron change, or real user home; all repositories, stubs, exports, and Git state are temporary and cleaned on success.

## Final status

**No known Critical, High, Medium, or Low finding remains open. Android export routing, database-driven menus/Settings, single canonical navigation, dynamic collision-free Roadmap layout, starter entity scopes, and repeat-safe updater behavior are implemented. All 274 API checks, 161 UI fallback checks, 7 static policy checks, 5 updater regression checks, typecheck, and production build pass. The explicitly documented real-browser interaction/layout pass and unavailable live-DB copy probe were not run.**
