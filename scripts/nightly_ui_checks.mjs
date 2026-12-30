import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI = path.join(ROOT, 'ui');
const BASE = (process.env.HUB_BASE_URL || '').replace(/\/$/, '');
const credentialsPath = process.env.HUB_NIGHTLY_CREDENTIALS;
const checksPath = process.env.HUB_NIGHTLY_FE_CHECKS;
const outputPath = process.env.HUB_NIGHTLY_UI_RESULTS;
const guardResultsPath = process.env.HUB_NIGHTLY_UI_GUARD_RESULTS || '';
const metadata = JSON.parse(fs.readFileSync(checksPath, 'utf8'));
const credentials = JSON.parse(fs.readFileSync(credentialsPath, 'utf8')).users;
const tokens = new Map();
const contracts = new Map(metadata.map(spec => [spec.id, []]));
const viewChecks = [];
const started = new Map();

function source(relative) {
  return fs.readFileSync(path.join(UI, relative), 'utf8');
}

function record(id, ok, detail) {
  if (!contracts.has(id)) throw new Error(`Unknown frontend case ${id}`);
  contracts.get(id).push({ ok: Boolean(ok), detail: String(detail || '') });
  return Boolean(ok);
}

function requireRecord(id, ok, detail) {
  if (!record(id, ok, detail)) throw new Error(detail);
}

async function raw(pathname, { method = 'GET', body, user, auth = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = user ? tokens.get(user) : tokens.get('qa_admin');
    if (token) headers['X-Auth-Token'] = token;
  }
  const response = await fetch(BASE + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, text, headers: response.headers };
}

async function api(pathname, options = {}) {
  const expected = options.expected ?? 200;
  const response = await raw(pathname, options);
  if (response.status !== expected) throw new Error(`${options.method || 'GET'} ${pathname}: expected ${expected}, got ${response.status}: ${response.text.slice(0, 240)}`);
  return response.data;
}

function fields(value, names) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && names.every(name => Object.prototype.hasOwnProperty.call(value, name));
}

function arrayFields(value, names) {
  return Array.isArray(value) && value.every(item => fields(item, names));
}

function collisionFree(payload) {
  const items = payload.items || [];
  const itemIds = new Set(items.map(item => item.id));
  const entries = [...items, ...(payload.bars || []).filter(bar => !itemIds.has(bar.id))];
  return (payload.tracks || []).every(track => {
    const lanes = new Map();
    for (const entry of entries.filter(item => item.track_id === track.id)) {
      if (!Number.isInteger(entry.lane_row)) return false;
      if (!lanes.has(entry.lane_row)) lanes.set(entry.lane_row, []);
      lanes.get(entry.lane_row).push(entry);
    }
    return [...lanes.values()].every(lane => {
      let latestEnd = '';
      for (const entry of lane.sort((a, b) => (a.start_date || '0000-01-01').localeCompare(b.start_date || '0000-01-01'))) {
        const start = entry.start_date || '0000-01-01';
        const end = entry.end_date || start;
        if (latestEnd && start <= latestEnd) return false;
        latestEnd = latestEnd > end ? latestEnd : end;
      }
      return true;
    });
  });
}

async function runCase(id, fn) {
  started.set(id, Date.now());
  try { await fn(); } catch (error) { record(id, false, error.stack || String(error)); }
}

async function loginUsers() {
  for (const user of credentials) {
    const response = await raw('/api/login', { method: 'POST', body: { username: user.username, password: user.password }, auth: false });
    if (response.status !== 200 || typeof response.data?.token !== 'string') throw new Error(`Login failed for ${user.username}: HTTP ${response.status}`);
    tokens.set(user.username, response.data.token);
  }
}

async function contractAuth() {
  const unauth = await raw('/api/me', { auth: false });
  record('FE-001', unauth.status === 401, `Unauthenticated /api/me returned ${unauth.status}`);
  for (const user of credentials.filter(item => item.username.startsWith('qa_'))) {
    const me = await api('/api/me', { user: user.username });
    record('FE-001', me.username === user.username && fields(me, ['name', 'role', 'user_type', 'permissions']), `Session and /me shape for ${user.username}`);
  }
  const client = await raw('/api/timereports/overview-gantt', { user: 'qa_client' });
  const viewer = await raw('/api/timereports/add', { method: 'POST', user: 'qa_viewer', body: {} });
  record('FE-001', client.status === 403 && viewer.status === 403, `Client Gantt ${client.status}; viewer mutation ${viewer.status}`);
}

async function contractSidebar() {
  for (const user of ['qa_admin', 'qa_pm', 'qa_consultant', 'qa_client', 'qa_viewer']) {
    const menu = await api('/api/menu-config', { user });
    const ids = (menu.sidebar_items || []).map(item => item.id);
    record('FE-002', ids.length === new Set(ids).size && ids.filter(id => id === 'home').length === 1 && !ids.includes('dashboard') && !ids.includes('list') && !ids.includes('settings'), `Canonical unique navigation for ${user}`);
    if (user === 'qa_admin') record('FE-002', ids.includes('roadmap') && ids.includes('app_store') && menu.sidebar_items.find(item => item.id === 'roadmap')?.visible !== false && menu.sidebar_items.find(item => item.id === 'app_store')?.visible !== false, 'Roadmap and App Store are enabled for admin');
  }
  const sidebar = source('src/components/Sidebar.tsx');
  record('FE-002', !sidebar.includes('overflow-y-auto') && !sidebar.includes('overflow-y-scroll') && sidebar.includes('More (⋯)') && sidebar.includes('overflow-visible') && sidebar.includes('ResizeObserver') && sidebar.includes('maxVisibleSlots') && sidebar.includes('<AccountMenu collapsed={collapsed} onNavigate={go} />') && !sidebar.includes('slice(0, 6)'), 'Sidebar source uses measured overflow-visible navigation with permanent footer controls');
}

async function contractUsers() {
  const users = await api('/api/users', { user: 'qa_admin' });
  record('FE-003', arrayFields(users, ['username', 'name', 'user_type']) && users.every(user => !('password' in user) && !('smtp_password' in user)), 'User picker payload has required fields and no password columns');
  const escalation = await raw('/api/users/add', { method: 'POST', user: 'qa_consultant', body: { username: 'fe-escalation', password: 'not-created', user_type: 'admin' } });
  record('FE-003', escalation.status === 403, `Non-admin user creation returned ${escalation.status}`);
  const picker = source('src/components/UserSelect.tsx');
  const time = source('src/components/views/TimeView.tsx');
  record('FE-003', picker.includes('export default') && time.includes('<UserSelect'), 'UserSelect component is used by Time Reporting');
}

async function contractTheme() {
  const original = await api('/api/preferences', { user: 'qa_admin' });
  try {
    await api('/api/preferences', { method: 'POST', user: 'qa_admin', body: { ...original, theme_mode: 'dark' } });
    const dark = await api('/api/preferences', { user: 'qa_admin' });
    record('FE-004', dark.theme_mode === 'dark' && fields(dark, ['background_preset', 'glass_intensity', 'dashboard_config', 'unsplash_photo']), 'Dark Liquid Glass and display preferences persist');
  } finally {
    await api('/api/preferences', { method: 'POST', user: 'qa_admin', body: { ...original, theme_mode: 'light' } });
  }
  const light = await api('/api/preferences', { user: 'qa_admin' });
  record('FE-004', light.theme_mode === 'light' && String(light.unsplash_photo?.url || '').startsWith('https://images.unsplash.com/'), 'Light Frosted restored with daily Unsplash defaults');
}

async function ganttPayload() {
  const gantt = await api('/api/timereports/overview-gantt', { user: 'qa_admin' });
  const reports = await api('/api/timereports', { user: 'qa_admin' });
  return { gantt, reports };
}

function ganttSorted(periods) {
  const current = new Date().toISOString().slice(0, 7);
  const keys = periods.map(period => period.period);
  const past = keys.filter(key => key < current);
  const future = keys.filter(key => key > current);
  return (!keys.includes(current) || keys[0] === current) && JSON.stringify(past) === JSON.stringify([...past].sort().reverse()) && JSON.stringify(future) === JSON.stringify([...future].sort());
}

async function contractGantt() {
  const { gantt, reports } = await ganttPayload();
  const ids = new Set(reports.map(report => report.id));
  record('FE-005', fields(gantt, ['periods', 'kpis', 'status_totals', 'available_years', 'active_contract']) && gantt.periods.length > 0 && gantt.periods.every(period => ids.has(period.report_id)), 'Gantt contains only user-created periods');
  record('FE-005', ganttSorted(gantt.periods) && gantt.periods.every(period => Array.isArray(period.weeks) && period.weeks.every(week => typeof week.logged_hours === 'number' && typeof week.fill_pct === 'number' && week.status && week.week_start && week.week_end)), 'Current-month-first sorting and live color-coded bar data');
}

async function contractNewPeriod() {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
  const customer = await api('/api/customers', { method: 'POST', user: 'qa_admin', body: { name: `FE Customer ${suffix}`, code: `FE${suffix}`.replace(/\D/g, '').slice(-12) } });
  const contract = await api('/api/contracts', { method: 'POST', user: 'qa_admin', body: { name: `FE Contract ${suffix}`, customer_id: customer.id, client_name: customer.name, supplier_entity: 'FE Supplier', currency: 'SEK', total_budget: 100000, default_hourly_rate: 1200, overtime_rate: 1800, default_period_hours: 160, default_task_label: 'FE work', billing_email: 'billing@example.com', status: 'active', is_default: 0, allow_pdf_attachment: 1 } });
  let programs = await api('/api/programs', { user: 'qa_admin' });
  const program = programs.find(item => item.id === 'PRG-01');
  requireRecord('FE-006', Boolean(program), 'PRG-01 is unavailable');
  const links = program.contract_ids.filter(id => id !== contract.id).map(id => [id, id === program.primary_contract_id]);
  links.push([contract.id, false]);
  await api('/api/programs/contracts', { method: 'POST', user: 'qa_admin', body: { program_id: program.id, contracts: links } });
  programs = await api('/api/programs', { user: 'qa_admin' });
  record('FE-006', programs.find(item => item.id === program.id)?.contract_ids.includes(contract.id), 'Created customer, contract, and PRG-01 link persisted');
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const period = `${year}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const payload = { program_id: program.id, contract_id: contract.id, period, period_start: `${period}-01`, period_end: `${period}-${String(lastDay).padStart(2, '0')}` };
  const created = await api('/api/timereports/add', { method: 'POST', user: 'qa_consultant', body: payload });
  const detail = await api(`/api/timereport/${encodeURIComponent(created.id)}/detail`, { user: 'qa_admin' });
  record('FE-006', detail.report.program_id === program.id && detail.report.contract_id === contract.id && !detail.report.project_id, 'New Period persisted without a project selector');
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const badEnd = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const crossMonth = await raw('/api/timereports/add', { method: 'POST', user: 'qa_consultant', body: { ...payload, period_end: badEnd } });
  record('FE-006', crossMonth.status === 400, `Cross-month period returned ${crossMonth.status}`);
  const time = source('src/components/views/TimeView.tsx');
  const modal = time.match(/function NewPeriodModal[\s\S]*?function LinkModal/)?.[0] || '';
  record('FE-006', modal.includes('Create period') && modal.includes('Program *') && modal.includes('Contract *') && !modal.includes('Project *'), 'New Period modal has program/contract and no project selector');
}

async function contractRates() {
  const { reports } = await ganttPayload();
  let matched = false;
  for (const report of reports) {
    const detail = await api(`/api/timereport/${encodeURIComponent(report.id)}/detail`, { user: 'qa_admin' });
    const types = new Set((detail.entries || []).map(entry => entry.rate_type || 'standard'));
    if (types.has('standard') && types.has('overtime') && detail.budget?.reported_hours === 10) {
      matched = detail.budget.reported_amount === 13200 && detail.entries.every(entry => entry.task_label);
      break;
    }
  }
  record('FE-007', matched, '8h standard + 2h overtime produce 10h/13200 with task labels');
}

async function contractSubmitFreeze() {
  const { reports } = await ganttPayload();
  const locked = reports.find(report => ['submitted', 'approved', 'invoiced', 'paid'].includes(report.status));
  requireRecord('FE-008', Boolean(locked), 'A submitted or later period is required');
  const detail = await api(`/api/timereport/${encodeURIComponent(locked.id)}/detail`, { user: 'qa_admin' });
  const snapshot = detail.report?.snapshot_json ? JSON.parse(detail.report.snapshot_json) : null;
  record('FE-008', Boolean(snapshot && typeof snapshot.default_hourly_rate === 'number'), 'Submit stored snapshot_json');
  const response = await raw('/api/timereport/add', { method: 'POST', user: 'qa_admin', body: { owner: 'qa_admin', hours: 1, day: locked.period_start, project_id: 'PRJ-R1', time_report_id: locked.id, rate_type: 'standard', task_label: 'FE freeze check' } });
  record('FE-008', response.status === 409, `Post-submit entry returned ${response.status}`);
}

async function contractInvoice() {
  const { reports } = await ganttPayload();
  const report = reports[0];
  requireRecord('FE-009', Boolean(report), 'A created period is required');
  const basis = await api(`/api/timereports/invoice-basis?report_id=${encodeURIComponent(report.id)}`, { user: 'qa_admin' });
  record('FE-009', fields(basis, ['invoice_basis_ref', 'period', 'contract', 'weekly_breakdown', 'project_breakdown', 'daily_entries', 'totals', 'approval_trail']), 'Invoice Basis JSON shape');
  const bad = await raw('/api/timereports/invoice-basis/send', { method: 'POST', user: 'qa_admin', body: { report_ids: [report.id], to: 'bad-email', mark_as_invoiced: false } });
  record('FE-009', bad.status === 400, `Bad email returned ${bad.status}`);
  const sent = await api('/api/timereports/invoice-basis/send', { method: 'POST', user: 'qa_admin', body: { report_ids: [report.id], to: 'billing@example.com', mark_as_invoiced: false } });
  record('FE-009', String(sent.sent?.[0]?.invoice_basis_ref || '').startsWith('IB-TR-'), 'Valid send returned IB-TR-* reference');
}

async function contractLifecycle() {
  const { reports } = await ganttPayload();
  const paid = reports.find(report => report.status === 'paid');
  requireRecord('FE-010', Boolean(paid), 'A paid period is required');
  const detail = await api(`/api/timereport/${encodeURIComponent(paid.id)}/detail`, { user: 'qa_admin' });
  const states = new Set((detail.history || []).map(item => item.new_status));
  record('FE-010', ['draft', 'submitted', 'approved', 'invoiced', 'paid'].every(state => states.has(state)), 'Five-stage lifecycle is present in history');
  const target = reports.find(report => report.status === 'submitted') || paid;
  const denied = await raw('/api/timereports/status', { method: 'POST', user: 'qa_consultant', body: { id: target.id, status: 'approved' } });
  record('FE-010', denied.status === 403, `Consultant approval returned ${denied.status}`);
}

async function contractOverview() {
  const dashboard = await api('/api/program-dashboard', { user: 'qa_admin' });
  const required = ['total_programs', 'active_projects', 'completed_deliverables', 'total_deliverables', 'delayed_items', 'deliverables_progress_pct', 'open_risks', 'critical_risks'];
  const forbidden = ['total_budget', 'total_actual_cost', 'budget_variance', 'planned_hours', 'actual_hours', 'hours_variance', 'resource_utilization_pct'];
  record('FE-011', fields(dashboard, ['meta', 'kpis', 'roadmap', 'burndown', 'projects_overview', 'risk_summary', 'by_workstream']) && required.every(key => key in dashboard.kpis) && forbidden.every(key => !(key in dashboard.kpis)), 'Program Overview has seven-KPI contract without budget/hours clutter');
  record('FE-011', dashboard.risk_summary?.counts?.critical === dashboard.kpis?.critical_risks && dashboard.risk_summary?.total === dashboard.kpis?.open_risks && Array.isArray(dashboard.burndown?.series) && dashboard.burndown.series.length > 0 && Array.isArray(dashboard.by_workstream) && dashboard.by_workstream.length > 0, 'Risk math, burndown, and workstreams are live');
  const component = source('src/components/views/ProgramDashboard.tsx');
  record('FE-011', component.includes('state.me?.name') && component.includes('prefs?.unsplash_photo') && component.includes('Open Multi-Year Roadmap'), 'Welcome Hero, real greeting, Unsplash, and Roadmap link are wired');
}

async function contractProjectDashboard() {
  const dashboard = await api('/api/projects/PRJ-R1/dashboard', { user: 'qa_admin' });
  record('FE-012', fields(dashboard, ['project', 'program', 'kpis', 'sap_phases', 'deliverables', 'gates', 'raid', 'wbs', 'calculated_rag', 'recent_status_reports']) && dashboard.project.id === 'PRJ-R1', 'Project Dashboard payload is complete');
  const missing = await raw('/api/projects/FE-MISSING/dashboard', { user: 'qa_admin' });
  record('FE-012', missing.status === 404, `Missing project returned ${missing.status}`);
}

async function roadmapPayload() {
  return api('/api/roadmap?program_id=PRG-01&view_mode=consolidated', { user: 'qa_admin' });
}

async function contractRoadmapAxes() {
  const roadmap = await roadmapPayload();
  record('FE-013', fields(roadmap.settings, ['start_year', 'length_years', 'end_year']) && roadmap.settings.end_year === roadmap.settings.start_year + roadmap.settings.length_years - 1, 'Roadmap year range matches settings');
  const component = source('src/components/views/ProgramRoadmapView.tsx');
  record('FE-013', component.includes('layout.years.map') && component.includes('[1, 2, 3, 4].map(quarter') && component.includes('Roadmap dependency arrows'), 'Years-top, quarters-bottom, and SVG arrow rendering are present');
}

async function contractRoadmapCollisions() {
  const roadmap = await roadmapPayload();
  record('FE-014', collisionFree(roadmap) && (roadmap.tracks || []).every(track => Number.isFinite(track.height) ? track.height >= 84 : true), 'Wave/project interval rows are collision-free');
  record('FE-014', (roadmap.items || []).every(item => Number.isInteger(item.lane_row)) && Object.values(roadmap.track_layout || {}).every(value => fields(value, ['height']) ? value.height >= 84 : true), 'Every roadmap item has a dynamic lane row');
}

async function contractMilestones() {
  const roadmap = await roadmapPayload();
  const types = new Set((roadmap.items || []).map(item => item.item_type));
  record('FE-015', ['wave', 'project', 'milestone', 'go_live'].every(type => types.has(type)) && roadmap.dependencies.length > 0 && roadmap.dependencies.every(dep => typeof dep.is_violation === 'boolean'), 'Waves, projects, milestones, go-lives, and dependency flags');
  const work = await api('/api/deliverables', { user: 'qa_admin' });
  record('FE-015', work.some(item => item.dtype === 'milestone') && roadmap.all_program_projects?.every(project => Array.isArray(project.entity_scopes)), 'Work Register milestone and entity scopes are present');
}

async function contractRoadmapResponsive() {
  const component = source('src/components/views/ProgramRoadmapView.tsx');
  const header = component.match(/<header[\s\S]*?<\/header>/)?.[0] || '';
  record('FE-016', header.includes('flex-wrap') && !header.includes('overflow-x-auto') && header.includes('Palette (') && (header.match(/<ActionMenu\b/g) || []).length === 1, 'Roadmap header wraps with one ActionMenu and no header scrollbar');
  record('FE-016', component.includes('min-h-[84px]') && component.includes('layout.trackHeights') && source('src/App.tsx').includes('overflow-x-hidden'), 'Dynamic swimlanes and page overflow containment');
}

async function contractStatusReports() {
  const payload = await api('/api/status-reports', { user: 'qa_admin' });
  const pairs = (payload.reports || []).map(report => [report.iso_year, report.iso_week]);
  const sorted = JSON.stringify(pairs) === JSON.stringify([...pairs].sort((a, b) => b[0] - a[0] || b[1] - a[1]));
  record('FE-017', fields(payload, ['reports', 'kpis']) && sorted && arrayFields(payload.reports, ['id', 'project_id', 'iso_year', 'iso_week', 'status', 'hub_rag', 'deliverables', 'raid']), 'Status Reports are newest ISO week first with live Deliverables and RAID');
  const saved = payload.reports.find(report => report.status !== 'draft');
  if (saved) {
    const detail = await api(`/api/status-reports/${encodeURIComponent(saved.id)}`, { user: 'qa_admin' });
    record('FE-017', fields(detail, ['id', 'status', 'summary', 'deliverables', 'raid', 'hub_rag', 'previous_week_report_id']), 'Status Report detail live/frozen shape');
  } else record('FE-017', false, 'No saved Status Report available');
}

async function contractSettingsTiles() {
  const menu = await api('/api/menu-config', { user: 'qa_admin' });
  const tiles = menu.settings_submenus || [];
  const groups = new Set(tiles.map(tile => tile.group_name));
  record('FE-018', tiles.length === 12 && tiles.some(tile => tile.id === 'mistral') && tiles.some(tile => tile.id === 'industries') && groups.size === 3 && arrayFields(tiles, ['id', 'group_name', 'label', 'subtitle', 'icon_key', 'position', 'visible']), 'Twelve DB-driven Settings tiles in three groups');
  const settings = source('src/components/views/SettingsView.tsx');
  record('FE-018', settings.includes('tile.group_name') && settings.includes('tile.subtitle') && settings.includes('TILE_ICONS[tile.icon_key]') && !settings.includes('TILE_META') && !settings.includes('app_store'), 'Settings renders API metadata without hardcoded tiles or App Store');
}

async function contractCustomers() {
  const customers = await api('/api/customers', { user: 'qa_admin' });
  record('FE-019', arrayFields(customers, ['id', 'name', 'code', 'primary_contact_name', 'contract_count', 'program_count', 'status']), 'Customers payload shape');
  record('FE-019', customers.some(customer => customer.status === 'active' && customer.contract_count > 0 && customer.program_count > 0), 'NC create/link/rename/archive/restore workflow left an active linked customer');
  const industries = await api('/api/industries?include_inactive=1', { user: 'qa_admin' });
  record('FE-019', arrayFields(industries.items, ['id', 'name', 'sort_order', 'active', 'usage_count']) && industries.items.length >= 16, 'Industries payload includes starter rows and usage counts');
  const enriched = await api('/api/customers/enrich', { method: 'POST', user: 'qa_admin', body: { name: 'FE Offline Safety', country: 'Sweden', country_code: 'SE' } });
  const structured = fields(enriched, ['found', 'enriched', 'candidates', 'sources', 'warning']) && typeof enriched.found === 'boolean' && fields(enriched.enriched, []) && Array.isArray(enriched.candidates) && Array.isArray(enriched.sources) && typeof enriched.warning === 'string';
  record('FE-019', structured && (!enriched.found || Object.keys(enriched.enriched).length > 0), 'Offline-safe enrichment returned structured found/enriched/candidates/sources/warning data');
}

async function contractEntities() {
  const name = `FE Entity ${Date.now()}`;
  const created = await api('/api/entities', { method: 'POST', user: 'qa_admin', body: { name, status: 'active' } });
  const id = created.id;
  requireRecord('FE-020', Boolean(id), 'Entity create returned no ID');
  const updated = await api('/api/entities', { method: 'POST', user: 'qa_admin', body: { id, name: name + ' Updated', status: 'active' } });
  const rows = await api('/api/entities', { user: 'qa_admin' });
  record('FE-020', (updated.id || id) === id && arrayFields(rows, ['id', 'name', 'parent_id', 'lead_username', 'project_count', 'child_count', 'status']) && rows.some(entity => entity.id === id && entity.name === name + ' Updated'), 'Entity create/read/update contract');
  const removed = await raw('/api/entities/delete', { method: 'POST', user: 'qa_admin', body: { id } });
  record('FE-020', removed.status === 200, `Entity delete returned ${removed.status}`);
}

async function contractRateFreeze() {
  const contracts = await api('/api/contracts', { user: 'qa_admin' });
  const reports = await api('/api/timereports', { user: 'qa_admin' });
  const candidate = contracts.find(contract => Number(contract.default_hourly_rate) === 1600 && ['2031-01', '2031-02', '2031-03'].every(period => reports.some(report => report.contract_id === contract.id && report.period === period)));
  requireRecord('FE-021', Boolean(candidate), 'CT rate-freeze fixture is unavailable');
  const expected = { '2031-01': 1600, '2031-02': 1200, '2031-03': 1200 };
  for (const [period, rate] of Object.entries(expected)) {
    const report = reports.find(item => item.contract_id === candidate.id && item.period === period);
    const detail = await api(`/api/timereport/${encodeURIComponent(report.id)}/detail`, { user: 'qa_admin' });
    record('FE-021', Number(detail.contract?.default_hourly_rate) === rate, `${period} rate ${detail.contract?.default_hourly_rate}; expected ${rate}`);
  }
}

async function contractRoleMenus() {
  const config = await api('/api/admin/role-menus?user_type=admin', { user: 'qa_admin' });
  record('FE-022', config.user_type === 'admin' && arrayFields(config.sidebar_items, ['id', 'visible', 'position']) && arrayFields(config.settings_submenus, ['id', 'visible', 'position']), 'Role Menus configures sidebar and Settings tiles');
  const denied = await raw('/api/admin/role-menus?user_type=admin', { user: 'qa_consultant' });
  record('FE-022', denied.status === 403, `Non-admin Role Menus returned ${denied.status}`);
  const menu = await api('/api/menu-config', { user: 'qa_admin' });
  record('FE-022', menu.sidebar_items.some(item => item.id === 'roadmap') && menu.settings_submenus.some(item => item.id === 'display'), 'Menu config reads live DB catalogs');
}

async function contractAppStore() {
  const store = await api('/api/app-store', { user: 'qa_admin' });
  const retired = /copilot|status drafter|executive briefing|health predictor|template guardian/i;
  const agents = store.agents || [];
  const groups = new Set(agents.map(agent => agent.fabric_group));
  const components = new Set(agents.filter(agent => agent.phase === 'Component').map(agent => agent.fabric_group));
  const layers = [...groups].filter(group => !components.has(group));
  record('FE-023', agents.length === 38 && store.counts?.agents_total === 38 && new Set(agents.map(agent => agent.name)).size === 38, 'Exactly 38 unique canonical Implex agents');
  record('FE-023', agents.every(agent => agent.boundary_not_do && agent.preconditions && !retired.test(agent.name)) && layers.length === 5 && components.size === 3 && ['Milestone Hub', 'Explore Compression', 'Wave Accelerator'].every(group => components.has(group)), `Five layers (${layers.length}), three component groups (${components.size}), trust boundaries, and zero retired names`);
  const items = [...(store.modules || []), ...agents];
  record('FE-023', (store.modules || []).length === 20 && items.length === 58 && new Set(items.map(item => item.icon_key)).size === 58 && new Set(items.map(item => item.cover_image_url)).size === 58 && new Set(items.map(item => item.description)).size === 58 && new Set(items.map(item => `${item.accent_from}:${item.accent_to}`)).size === 58 && items.every(item => item.cover_image_url.startsWith('https://images.unsplash.com/photo-') && item.screenshots?.length === 3), '20 modules + 38 agents have unique metadata, verified-format photos, and three previews');
  const detail = await api('/api/app-store/detail?kind=module&id=hub_files', { user: 'qa_admin' });
  record('FE-023', detail.route_view === 'files' && detail.openable === true && fields(detail, ['screenshots', 'long_description', 'whats_new', 'highlights', 'owned', 'enabled', 'price_cents', 'billing_cycle', 'cover_credit_name', 'cover_credit_url']), 'Play Store detail payload and real Hub Files Open route');
  const iconSource = source('src/lib/appIcons.ts');
  const storeSource = source('src/components/views/AppStoreView.tsx');
  record('FE-023', items.every(item => iconSource.includes(`${item.icon_key}:`)) && storeSource.includes('const openApp') && storeSource.includes('from-slate-950/90 via-slate-900/55 to-slate-900/20') && storeSource.includes('snap-x snap-mandatory') && !storeSource.includes('categories.map') && !storeSource.includes('phases.map'), 'Complete icon dictionary, central Open helper, dark hero, detail carousel, and no category/phase bars');
}

async function contractAgentRun() {
  const store = await api('/api/app-store', { user: 'qa_admin' });
  const selected = store.agents.filter(agent => agent.name === 'Program Pulse' || agent.fabric_group === 'Milestone Hub');
  record('FE-024', selected.length === 6, `Found ${selected.length} core/Milestone Hub agents`);
  for (const agent of selected) {
    const run = await api('/api/agents/run', { method: 'POST', user: 'qa_consultant', body: { name: agent.name, prompt: 'FE offline verification' } });
    record('FE-024', run.engine === 'hub-live-engine' && typeof run.reply === 'string' && run.reply.length > 0, `Offline Run Agent: ${agent.name}`);
  }
  const agent = store.agents.find(item => item.enabled);
  if (agent) {
    const denied = await raw('/api/agents/toggle', { method: 'POST', user: 'qa_consultant', body: { name: agent.name, enabled: false } });
    record('FE-024', denied.status === 403, `Non-admin toggle returned ${denied.status}`);
    await api('/api/agents/toggle', { method: 'POST', user: 'qa_admin', body: { name: agent.name, enabled: false } });
    await api('/api/agents/toggle', { method: 'POST', user: 'qa_admin', body: { name: agent.name, enabled: true } });
    record('FE-024', true, `Admin toggle restored ${agent.name}`);
  }
}

async function contractQaLatest() {
  const unauth = await raw('/api/qa/nightly/latest', { auth: false });
  const denied = await raw('/api/qa/nightly/latest', { user: 'qa_consultant' });
  const latest = await api('/api/qa/nightly/latest', { user: 'qa_admin' });
  record('FE-025', unauth.status === 401 && denied.status === 403, `QA latest auth ${unauth.status}/${denied.status}`);
  record('FE-025', fields(latest, ['latest', 'recent_runs', 'directory']) && Array.isArray(latest.recent_runs), 'QA latest report and recent-runs shape');
  const app = source('src/components/views/AppStoreView.tsx');
  record('FE-025', app.includes('Run Nightly QA') && app.includes('Run Nightly Suite Now') && app.includes('<Modal wide'), 'Admin App Store QA menu and wide Portal modal are wired');
  record('FE-025', app.includes('Pass rate') && app.includes('TP-01–TP-08 breakdown') && app.includes('Failed or blocked case IDs') && app.includes('MANUAL_SPOTCHECK'), 'QA modal exposes pass rate, verdict, TP-01..TP-08, failed IDs, and MANUAL_SPOTCHECK count');
}

async function contractExports() {
  const unauth = await raw('/api/exports/save-file', { method: 'POST', body: { filename: 'fe-unauth.txt', text: 'no' }, auth: false });
  record('FE-026', unauth.status === 401, `Unauthenticated export returned ${unauth.status}`);
  const saved = await api('/api/exports/save-file', { method: 'POST', user: 'qa_viewer', body: { filename: 'fe-nightly.txt', text: 'nightly ✓' } });
  record('FE-026', saved.ok === true && !saved.filename.includes('..') && fs.readFileSync(saved.path, 'utf8') === 'nightly ✓', 'Text export writes exact UTF-8 content');
  const traversal = await raw('/api/exports/save-file', { method: 'POST', user: 'qa_viewer', body: { filename: '../fe-escape.txt', text: 'blocked' } });
  record('FE-026', traversal.status === 400, `Traversal returned ${traversal.status}`);
  const denied = await raw('/api/exports/backup-db', { method: 'POST', user: 'qa_consultant', body: {} });
  const backup = await api('/api/exports/backup-db', { method: 'POST', user: 'qa_admin', body: {} });
  const header = fs.readFileSync(backup.path).subarray(0, 16).toString();
  record('FE-026', denied.status === 403 && backup.ok === true && header === 'SQLite format 3\u0000', `Backup auth ${denied.status}; valid SQLite header ${JSON.stringify(header)}`);
}

async function contractResponsiveGovernance() {
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(target);
    }
  }
  visit(path.join(UI, 'src'));
  const native = files.filter(file => /(?<![\w$])(?:alert|confirm|prompt)\s*\(/.test(fs.readFileSync(file, 'utf8')));
  const app = source('src/App.tsx');
  const css = source('src/index.css');
  const dialog = source('src/components/Dialog.tsx');
  record('FE-027', native.length === 0 && app.includes('overflow-y-auto overflow-x-hidden') && app.includes('min-w-0 flex-1') && css.includes('max-width: 100%') && css.includes('@media (max-width: 640px)'), 'Native-dialog ban and desktop/mobile containment contracts');
  record('FE-027', dialog.includes('createPortal') && dialog.includes('Escape') && source('src/components/Sidebar.tsx').includes('overflow-visible'), 'Portal Modal, Escape, and zero-scroll Sidebar governance');
  const index = await raw('/', { auth: false });
  record('FE-027', index.status === 200 && String(index.headers.get('cache-control')).includes('no-store') && index.text.includes('<div id="root"></div>'), 'Built index is served with Cache-Control no-store');
}

async function contractEveryView() {
  const specs = [
    ['App Shell Session', '/api/me', data => fields(data, ['username', 'name', 'role', 'user_type', 'permissions'])],
    ['Program Overview', '/api/program-dashboard', data => fields(data, ['meta', 'kpis', 'projects_overview'])],
    ['Program Roadmap', '/api/roadmap?program_id=PRG-01&view_mode=consolidated', data => fields(data, ['settings', 'tracks', 'items', 'dependencies'])],
    ['Program Kanban / Projects / Settings Entities & Mapping', '/api/program', data => Array.isArray(data.projects) && Array.isArray(data.phases)],
    ['Program Flow', '/api/kanban/program-flow?mode=phases', data => Array.isArray(data.phases) && Array.isArray(data.cards)],
    ['Kanban Setup', '/api/kanban/setup', data => fields(data, ['customers', 'programs', 'projects', 'contracts'])],
    ['Projects / Time Reporting / Status Reports / Settings Programs & Mapping', '/api/programs', data => Array.isArray(data)],
    ['Project Dashboard', '/api/projects/PRJ-R1/dashboard', data => fields(data, ['project', 'kpis', 'deliverables'])],
    ['Work', '/api/deliverables', data => Array.isArray(data)],
    ['Gates', '/api/gates', data => Array.isArray(data)],
    ['Time Reporting Gantt', '/api/timereports/overview-gantt', data => Array.isArray(data.periods)],
    ['Time Reporting Periods List', '/api/timereports', data => Array.isArray(data)],
    ['Time Reporting Active Contracts', '/api/contracts?status=active', data => Array.isArray(data)],
    ['Weekly Status Reports', '/api/status-reports', data => Array.isArray(data.reports)],
    ['App Store', '/api/app-store', data => data.agents?.length === 38 && data.modules?.length === 20],
    ['App Store Detail', '/api/app-store/detail?kind=agent&id=program_pulse', data => data.kind === 'agent' && data.openable === true && Array.isArray(data.screenshots) && data.screenshots.length === 3 && Boolean(data.boundary_not_do && data.preconditions)],
    ['Hub Files', '/api/files', data => Array.isArray(data.files) && data.files.every(item => fields(item, ['filename', 'size', 'modified_at']) && Object.keys(item).length === 3)],
    ['Decisions', '/api/ledger', data => Array.isArray(data)],
    ['RAID', '/api/raid', data => Array.isArray(data)],
    ['Expenses', '/api/expenses', data => Array.isArray(data)],
    ['Resources Overview', '/api/resources/overview', data => fields(data, ['kpis', 'capacity_trend', 'conflicts'])],
    ['Resources Directory', '/api/resources', data => fields(data, ['resources', 'filter_options']) && Array.isArray(data.resources)],
    ['Resources Capacity', '/api/resources/capacity?bucket=week&periods=12', data => fields(data, ['buckets', 'rows']) && Array.isArray(data.buckets) && Array.isArray(data.rows)],
    ['Resources Actuals', '/api/resources/actuals', data => arrayFields(data, ['resource_id', 'name', 'planned', 'actual', 'status_flag'])],
    ['Readiness', '/api/readiness', data => data && typeof data === 'object'],
    ['Settings', '/api/menu-config', data => data.settings_submenus?.length === 12],
    ['Settings Customers', '/api/customers', data => Array.isArray(data)],
    ['Settings Entities', '/api/entities', data => Array.isArray(data)],
    ['Settings Contracts', '/api/contracts', data => Array.isArray(data)],
    ['Settings Users & Roles', '/api/users', data => arrayFields(data, ['username', 'name', 'user_type']) && data.every(user => !('password' in user) && !('smtp_password' in user))],
    ['Settings Role Menus', '/api/admin/role-menus?user_type=admin', data => Array.isArray(data.sidebar_items)],
    ['App Shell / Program Overview / Settings Display', '/api/preferences', data => fields(data, ['theme_mode', 'unsplash_photo'])],
    ['Settings Billing & Mail SMTP', '/api/settings', data => fields(data, ['program_settings']) && arrayFields(data.program_settings, ['key', 'value']) && data.program_settings.some(item => item.key === 'smtp_password' && (item.value === '' || item.value === '••••••••'))],
  ];
  for (const [view, pathname, validate] of specs) {
    try {
      const data = await api(pathname, { user: 'qa_admin' });
      const ok = Boolean(validate(data));
      viewChecks.push({ view, path: pathname, status: 200, ok, mode: 'API', detail: ok ? 'JSON shape matched' : 'JSON shape mismatch' });
      record('FE-028', ok, `${view} JSON shape`);
    } catch (error) {
      viewChecks.push({ view, path: pathname, status: 0, ok: false, mode: 'API', detail: String(error) });
      record('FE-028', false, `${view}: ${error}`);
    }
  }
  for (const user of ['qa_admin', 'qa_pm', 'qa_consultant', 'qa_client', 'qa_viewer']) {
    const me = await api('/api/me', { user });
    const menu = await api('/api/menu-config', { user });
    record('FE-028', me.username === user && Array.isArray(menu.sidebar_items), `Shell contracts for ${user}`);
  }
}

function finalizeResults(staticChecks, guardError) {
  const guardFailures = staticChecks.filter(check => check.status !== 'PASS');
  return metadata.map(spec => {
    const checks = contracts.get(spec.id) || [];
    const duration = Date.now() - (started.get(spec.id) || Date.now());
    const exactCheck = String(spec.check || spec.title || spec.id).replace(/\s+/g, ' ').trim();
    const base = { id: spec.id, plan_id: spec.plan_id, priority: spec.priority, duration_ms: duration };
    if (spec.missing) return { ...base, status: 'BLOCKED', detail: `Case definition is missing from the workbook. MANUAL_SPOTCHECK: ${exactCheck}` };
    if (guardError || !staticChecks.length || guardFailures.length) {
      const detail = guardError || guardFailures.map(check => `${check.id} ${check.name}: ${check.detail}`).join(' | ') || 'Static UI governance/build evidence is missing';
      return { ...base, status: 'FAIL', detail: `${detail}${spec.manual ? ` MANUAL_SPOTCHECK: ${exactCheck}` : ''}`.slice(0, 2500) };
    }
    const failed = checks.filter(check => !check.ok);
    if (!checks.length || failed.length) {
      const detail = failed.map(check => check.detail).join(' | ') || 'No API/static contract executed';
      return { ...base, status: 'FAIL', detail: `${detail}${spec.manual ? ` MANUAL_SPOTCHECK: ${exactCheck}` : ''}`.slice(0, 2500) };
    }
    if (spec.manual) return { ...base, status: 'MANUAL_SPOTCHECK', detail: `Automated static/API assertions PASS (${checks.length}); this is not a visual or interactive PASS. MANUAL_SPOTCHECK: ${exactCheck}` };
    return { ...base, status: 'PASS', detail: `Automated static/API assertions PASS (${checks.length}); scope is limited to those contracts, not visual rendering or click execution.` };
  });
}

let fatal = '';
let staticChecks = [];
let guardError = '';
try {
  if (!BASE || !credentialsPath || !checksPath || !outputPath) throw new Error('HUB_BASE_URL, HUB_NIGHTLY_CREDENTIALS, HUB_NIGHTLY_FE_CHECKS, and HUB_NIGHTLY_UI_RESULTS are required');
  const baseUrl = new URL(BASE);
  if (baseUrl.protocol !== 'http:' || baseUrl.hostname !== '127.0.0.1') throw new Error('HUB_BASE_URL must use http on 127.0.0.1');
  if (!guardResultsPath) throw new Error('HUB_NIGHTLY_UI_GUARD_RESULTS is required so the static/build gate cannot be bypassed');
  const guardPayload = JSON.parse(fs.readFileSync(guardResultsPath, 'utf8'));
  staticChecks = Array.isArray(guardPayload.checks) ? guardPayload.checks : [];
  if (!staticChecks.length) guardError = 'Static UI governance returned no check results';
  await loginUsers();
  const cases = [
    ['FE-001', contractAuth], ['FE-002', contractSidebar], ['FE-003', contractUsers], ['FE-004', contractTheme],
    ['FE-005', contractGantt], ['FE-006', contractNewPeriod], ['FE-007', contractRates], ['FE-008', contractSubmitFreeze], ['FE-009', contractInvoice], ['FE-010', contractLifecycle],
    ['FE-011', contractOverview], ['FE-012', contractProjectDashboard], ['FE-013', contractRoadmapAxes], ['FE-014', contractRoadmapCollisions], ['FE-015', contractMilestones], ['FE-016', contractRoadmapResponsive],
    ['FE-017', contractStatusReports], ['FE-018', contractSettingsTiles], ['FE-019', contractCustomers], ['FE-020', contractEntities], ['FE-021', contractRateFreeze], ['FE-022', contractRoleMenus],
    ['FE-023', contractAppStore], ['FE-024', contractAgentRun], ['FE-025', contractQaLatest], ['FE-026', contractExports], ['FE-027', contractResponsiveGovernance], ['FE-028', contractEveryView],
  ];
  for (const [id, fn] of cases) await runCase(id, fn);
} catch (error) {
  fatal = error.stack || String(error);
  for (const spec of metadata) if (!(contracts.get(spec.id) || []).length) record(spec.id, false, fatal);
}

const results = finalizeResults(staticChecks, guardError);
const payload = { mode: 'STATIC_API_WITH_MANUAL_SPOTCHECK', results, view_checks: viewChecks, static_checks: staticChecks, fatal };
fs.writeFileSync(outputPath, JSON.stringify(payload, null, 2) + '\n');
for (const result of results) console.log(`${result.status.padEnd(17)} ${result.id} ${result.detail}`);
console.log(`UI MODE ${payload.mode} TOTAL ${results.length} PASS ${results.filter(result => result.status === 'PASS').length} FAIL ${results.filter(result => result.status === 'FAIL').length} BLOCKED ${results.filter(result => result.status === 'BLOCKED').length} MANUAL_SPOTCHECK ${results.filter(result => result.status === 'MANUAL_SPOTCHECK').length}`);
if (fatal) console.error(fatal);
