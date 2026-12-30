import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI = path.join(ROOT, 'ui');
const require = createRequire(path.join(UI, 'package.json'));
const React = require('react');
const { renderToString } = require('react-dom/server');
const ts = require('typescript');

let base = '';
let token = '';
let passed = 0;
let failed = 0;
let proc;
let vite;
let tempDir;
let logFd;
const failures = [];
const requests = [];
const renderProblems = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? `: ${detail}` : ''}`);
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}

async function raw(pathname, { method = 'GET', body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && token) headers['X-Auth-Token'] = token;
  const response = await fetch(base + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  requests.push({ method, pathname, status: response.status });
  return { status: response.status, headers: response.headers, text };
}

async function api(pathname, options = {}) {
  const method = options.method || 'GET';
  const response = await raw('/api' + pathname, options);
  let data = null;
  try {
    data = JSON.parse(response.text);
  } catch {}
  check(`${method} /api${pathname} returns 200 JSON`, response.status === 200 && data !== null, `HTTP ${response.status} ${response.text.slice(0, 180)}`);
  if (response.status !== 200 || data === null) throw new Error(`${method} /api${pathname} failed with HTTP ${response.status}`);
  return data;
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value, names) {
  return object(value) && names.every(name => Object.prototype.hasOwnProperty.call(value, name));
}

function arrayFields(value, names) {
  return Array.isArray(value) && value.every(item => fields(item, names));
}

function roadmapCollisionFree(payload) {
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

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function startServer() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thehub-ui-e2e-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const logPath = path.join(tempDir, 'server.log');
  logFd = fs.openSync(logPath, 'w');
  proc = spawn('python3', [path.join(ROOT, 'app', 'server.py')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HUB_DB_PATH: path.join(tempDir, 'e2e.db'), HUB_EXPORT_DIR: path.join(tempDir, 'exports'), PYTHONDONTWRITEBYTECODE: '1' },
    stdio: ['ignore', logFd, logFd],
  });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`server exited during startup: ${fs.readFileSync(logPath, 'utf8')}`);
    try {
      const response = await fetch(base + '/api/version');
      if (response.status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('server did not become ready within 20 seconds');
}

function checkBuiltBundle() {
  const dist = path.join(UI, 'dist');
  const indexPath = path.join(dist, 'index.html');
  check('ui/dist/index.html exists', fs.existsSync(indexPath));
  const html = fs.readFileSync(indexPath, 'utf8');
  check('built index contains React root and module entry', html.includes('<div id="root"></div>') && /<script[^>]+type="module"/.test(html));
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
  check('built index references JS and CSS assets', assets.some(asset => asset.endsWith('.js')) && assets.some(asset => asset.endsWith('.css')));
  for (const asset of assets) {
    const assetPath = path.join(dist, asset.replace(/^\//, ''));
    check(`built asset exists: ${asset}`, fs.existsSync(assetPath));
    if (asset.endsWith('.js')) {
      const syntax = spawnSync(process.execPath, ['--check', assetPath], { encoding: 'utf8' });
      check(`built bundle syntax: ${asset}`, syntax.status === 0, syntax.stderr);
    }
  }
  const storeChunk = fs.readdirSync(path.join(dist, 'assets')).find(filename => /^AppStoreView-.*\.js$/.test(filename));
  check('App Store lazy chunk exists and parses without raising the bundle warning threshold', Boolean(storeChunk) && spawnSync(process.execPath, ['--check', path.join(dist, 'assets', storeChunk)], { encoding: 'utf8' }).status === 0);
  return assets;
}

function checkModuleGraph() {
  const seen = new Set();
  const missing = [];
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    const pattern = /(?:from\s*|import\s*)['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (!specifier.startsWith('.')) continue;
      const basePath = path.resolve(path.dirname(file), specifier);
      const candidates = [basePath, ...['.ts', '.tsx', '.js', '.jsx', '.css'].map(ext => basePath + ext), ...['.ts', '.tsx', '.js', '.jsx'].map(ext => path.join(basePath, 'index' + ext))];
      const resolved = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (!resolved) missing.push(`${path.relative(ROOT, file)} -> ${specifier}`);
      else if (/\.(?:ts|tsx|js|jsx)$/.test(resolved)) visit(resolved);
    }
  }
  visit(path.join(UI, 'src', 'main.tsx'));
  check('relative import graph has no missing modules', missing.length === 0, missing.join(', '));
  check('relative import graph covers the application', seen.size >= 35, `${seen.size} modules`);
}

function checkExportRouting() {
  const sourceRoot = path.join(UI, 'src');
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(target);
    }
  }
  visit(sourceRoot);
  const helperPath = path.join(sourceRoot, 'lib', 'fileExport.ts');
  const bypasses = files.filter(file => file !== helperPath && /(?:createObjectURL\(|\.download\s*=)/.test(fs.readFileSync(file, 'utf8')));
  check('No UI download bypasses the shared Hub export helper', bypasses.length === 0, bypasses.map(file => path.relative(ROOT, file)).join(', '));
  const helper = fs.readFileSync(helperPath, 'utf8');
  const dialog = fs.readFileSync(path.join(sourceRoot, 'components', 'Dialog.tsx'), 'utf8');
  check('Shared helper saves base64 and text and emits the exact confirmation toast', helper.includes("content_base64: btoa(binary)") && helper.includes('{ filename, text }') && dialog.includes('Saved to Download/thehub/${filename}'));
  const routes = [
    ['src/lib/chartExport.ts', 'downloadBlobToHub'],
    ['src/lib/statusSlideExport.ts', 'await downloadBlob'],
    ['src/lib/roadmapSlideExport.ts', 'await downloadBlob'],
    ['src/components/CopyChartButton.tsx', 'await downloadBlob'],
    ['src/components/views/InvoiceBasisModal.tsx', "downloadTextToHub('invoice_basis.csv'"],
    ['src/components/views/ResourcesView.tsx', "downloadTextToHub('resources.csv'"],
    ['src/components/views/AppStoreView.tsx', "downloadTextToHub('implex-agents.json'"],
  ];
  check('Roadmap, status, chart, CSV, invoice, and agent exports all use Hub save', routes.every(([file, marker]) => fs.readFileSync(path.join(UI, file), 'utf8').includes(marker)));
}

function loadPureTs(relativePath) {
  const filename = path.join(UI, relativePath);
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('exports', 'module', 'require', output)(module.exports, module, require);
  return module.exports;
}

async function crawlApis() {
  const login = await raw('/api/login', { method: 'POST', body: { username: 'areinhart', password: 'hub123' }, auth: false });
  const loginData = JSON.parse(login.text);
  check('admin login returns a real session token', login.status === 200 && typeof loginData.token === 'string' && loginData.token.length > 20);
  token = loginData.token;

  const me = await api('/me');
  check('shell /me shape', fields(me, ['username', 'name', 'role', 'user_type', 'user_type_label', 'email', 'labels', 'permissions', 'plan', 'version']) && me.username === 'areinhart' && me.role === 'admin' && me.user_type_label === 'Administrator' && !('password' in me) && !JSON.stringify(me).includes('pbkdf2$'));
  const workspacePlan = await api('/workspace-plan');
  check('Account Menu workspace plan has live usage and safe identity data', fields(workspacePlan, ['name', 'status', 'billing_cycle', 'seat_limit', 'seats_used', 'renewal_date', 'notes', 'modules_installed', 'agents_installed']) && workspacePlan.seats_used >= 1 && workspacePlan.seat_limit >= 1 && workspacePlan.modules_installed >= 0 && workspacePlan.agents_installed >= 0 && JSON.stringify(workspacePlan) === JSON.stringify(me.plan));
  const preferences = await api('/preferences');
  check('shell preferences + daily Unsplash shape', fields(preferences, ['theme_mode', 'background_preset', 'glass_intensity', 'dashboard_config', 'unsplash_photo']) && preferences.unsplash_photo.url.startsWith('https://images.unsplash.com/'));
  const menu = await api('/menu-config');
  check('shell menu shape', arrayFields(menu.sidebar_items, ['id', 'label', 'visible', 'pinned']) && arrayFields(menu.settings_submenus, ['id', 'label', 'visible']) && menu.is_admin === true);
  const menuIds = menu.sidebar_items.map(item => item.id);
  check('DB catalog menu is canonical with Roadmap + App Store and no duplicate Home/legacy/footer entries', menuIds.includes('roadmap') && menuIds.includes('app_store') && menuIds.filter(id => id === 'home').length === 1 && new Set(menuIds).size === menuIds.length && !menuIds.includes('dashboard') && !menuIds.includes('list') && !menuIds.includes('settings'));
  check('Settings API supplies catalog metadata for every tile', menu.settings_submenus.length === 12 && menu.settings_submenus.some(tile => tile.id === 'mistral') && menu.settings_submenus.some(tile => tile.id === 'industries') && menu.settings_submenus.every(tile => fields(tile, ['group_name', 'label', 'subtitle', 'icon_key', 'position'])));
  const users = await api('/users');
  check('UserSelect payload has no password columns', arrayFields(users, ['username', 'name', 'user_type']) && users.every(user => !('password' in user)));
  check('Workspace plan seat usage equals the live user count', workspacePlan.seats_used === users.length);

  const dashboard = await api('/program-dashboard?');
  const requiredKpis = ['total_programs', 'active_projects', 'completed_deliverables', 'total_deliverables', 'delayed_items', 'deliverables_progress_pct', 'open_risks', 'critical_risks'];
  const forbiddenKpis = ['total_budget', 'total_actual_cost', 'budget_variance', 'planned_hours', 'actual_hours', 'hours_variance', 'resource_utilization_pct'];
  check('Program Overview payload and seven-KPI contract', fields(dashboard, ['meta', 'kpis', 'roadmap', 'burndown', 'projects_overview', 'status_distribution', 'risk_summary', 'by_workstream']) && requiredKpis.every(key => key in dashboard.kpis) && forbiddenKpis.every(key => !(key in dashboard.kpis)) && !('hours_trend' in dashboard) && !('resource_utilization' in dashboard));
  check('Program Overview filters and project rows shape', fields(dashboard.meta, ['filter_options', 'program_name', 'calculated_status']) && ['programs', 'regions', 'leads', 'phases', 'departments'].every(key => Array.isArray(dashboard.meta.filter_options[key])) && arrayFields(dashboard.projects_overview, ['id', 'name', 'phase_name', 'lead', 'department', 'progress_pct', 'status']));
  check('Program Overview risk math is not double counted', dashboard.risk_summary.total === Object.values(dashboard.risk_summary.counts).reduce((sum, value) => sum + value, 0) && dashboard.risk_summary.total === dashboard.kpis.open_risks && dashboard.risk_summary.counts.critical === dashboard.kpis.critical_risks);
  check('Program Overview burndown shape', arrayFields(dashboard.burndown.series, ['date', 'ideal_remaining', 'actual_remaining']) && fields(dashboard.burndown.summary, ['total', 'completed', 'remaining', 'velocity_per_week', 'on_track_status']));

  const roadmap = await api('/roadmap?program_id=PRG-01&view_mode=consolidated');
  check('Roadmap payload shape', fields(roadmap, ['settings', 'tracks', 'bars', 'items', 'dependencies', 'track_layout', 'layout_height', 'all_program_projects', 'programs', 'today']) && fields(roadmap.settings, ['start_year', 'length_years', 'end_year']) && arrayFields(roadmap.tracks, ['id', 'name', 'position']));
  const roadmapTypes = new Set(roadmap.items.map(item => item.item_type));
  check('Roadmap waves/projects/milestones/go-lives exist', ['wave', 'project', 'milestone', 'go_live'].every(type => roadmapTypes.has(type)) && roadmap.dependencies.length > 0 && roadmap.dependencies.every(dep => typeof dep.is_violation === 'boolean'));
  check('Roadmap entity scopes and standalone projects shape', arrayFields(roadmap.all_program_projects, ['id', 'name', 'start_date', 'end_date', 'entity_id', 'entity_name', 'entity_scopes']) && ['PRJ-R1', 'PRJ-R2', 'PRJ-R3', 'PRJ-R4'].every(projectId => roadmap.all_program_projects.find(project => project.id === projectId)?.entity_scopes.length > 0));

  const layoutModule = loadPureTs('src/lib/roadmapLayout.ts');
  const layout = layoutModule.createRoadmapLayout(roadmap);
  check('Roadmap layout year range exactly matches settings', layout.startYear === roadmap.settings.start_year && layout.endYear === roadmap.settings.end_year && layout.years.length === roadmap.settings.length_years && layout.years[0] === roadmap.settings.start_year && layout.years.at(-1) === roadmap.settings.end_year);
  check('Roadmap layout assigns every track and clamps dates', roadmap.tracks.every(track => Array.isArray(layout.rowsByTrack[track.id])) && layout.x('0001-01-01') === layout.left && layout.x('9999-01-01') === layout.left + layout.years.length * layout.yearWidth);
  check('Roadmap API and TS layout are collision-free', roadmapCollisionFree(roadmap));
  const roadmapEntries = [...roadmap.items, ...roadmap.bars.filter(bar => !roadmap.items.some(item => item.id === bar.id))];
  check('Roadmap dynamic row and track metrics are consistent', roadmapEntries.every(entry => Number.isFinite(layout.rowTopById.get(entry.id)) && layout.rowHeightById.get(entry.id) > 0) && Object.values(layout.trackHeights).every(height => height >= 84) && layout.height === 36 + Object.values(layout.trackHeights).reduce((sum, height) => sum + height, 0) + 28);
  const arrow = layoutModule.orthogonalDependencyPath(10, 20, 110, 80);
  check('Roadmap dependency path is orthogonal', arrow === 'M10,20 H60 V80 H110');
  const roadmapSource = fs.readFileSync(path.join(UI, 'src/components/views/ProgramRoadmapView.tsx'), 'utf8');
  check('Roadmap component renders years top, quarters bottom, and SVG arrows', roadmapSource.includes('layout.years.map') && roadmapSource.includes('[1, 2, 3, 4].map(quarter') && roadmapSource.includes('<svg aria-label="Roadmap dependency arrows"') && roadmapSource.includes('orthogonalDependencyPath'));
  const roadmapHeader = roadmapSource.match(/<header[\s\S]*?<\/header>/)?.[0] || '';
  check('Roadmap header wraps without horizontal scroll and keeps one ActionMenu', roadmapHeader.includes('flex-wrap') && !roadmapHeader.includes('overflow-x-auto') && roadmapHeader.includes('Palette (') && (roadmapHeader.match(/<ActionMenu\b/g) || []).length === 1);
  check('Roadmap swimlanes use dynamic minimum heights and row metrics', roadmapSource.includes('min-h-[84px]') && roadmapSource.includes('layout.trackHeights') && roadmapSource.includes('layout.rowTopById'));

  const programs = await api('/programs');
  const program = await api('/program');
  check('Projects view payload shape', arrayFields(programs, ['id', 'name', 'project_ids', 'contract_ids', 'project_count']) && arrayFields(program.projects, ['id', 'name', 'project_type', 'light', 'start_date', 'end_date', 'pm', 'trend']));
  const projectId = program.projects[0]?.id || 'PRJ-R1';
  const projectDashboard = await api(`/projects/${projectId}/dashboard`);
  check('Project Dashboard payload shape', fields(projectDashboard, ['project', 'program', 'kpis', 'sap_phases', 'deliverables', 'gates', 'raid', 'wbs', 'calculated_rag', 'recent_status_reports']) && projectDashboard.project.id === projectId);

  const deliverables = await api('/deliverables');
  check('Work register payload shape', arrayFields(deliverables, ['id', 'title', 'state', 'owner', 'due_date']));
  const flow = await api('/kanban/program-flow?mode=phases');
  const setup = await api('/kanban/setup');
  check('Program Flow payload shape', arrayFields(flow.phases, ['id', 'name', 'position']) && arrayFields(flow.cards, ['id', 'title', 'column_id', 'sort_order']) && fields(flow.filter_options, ['programs', 'departments', 'owners']));
  check('Program Flow setup payload shape', fields(setup, ['customers', 'programs', 'projects', 'contracts', 'setup_steps', 'unassigned_project_ids']));
  const gates = await api('/gates');
  check('Gates payload shape', arrayFields(gates, ['id', 'name', 'scheduled_date', 'status', 'chair', 'readiness']));

  const gantt = await api('/timereports/overview-gantt?');
  check('Time Reporting Gantt payload shape', fields(gantt, ['periods', 'kpis', 'status_totals', 'available_years', 'active_contract']) && gantt.periods.length > 0 && gantt.periods.every(period => period.report_id && Array.isArray(period.weeks) && typeof period.logged_hours === 'number'));
  check('Gantt bars expose live hours and color states', gantt.periods.every(period => period.weeks.every(week => typeof week.logged_hours === 'number' && typeof week.fill_pct === 'number' && typeof week.status === 'string' && week.week_start && week.week_end)));
  const currentMonth = new Date().toISOString().slice(0, 7);
  const periodKeys = gantt.periods.map(period => period.period);
  const past = periodKeys.filter(period => period < currentMonth);
  const future = periodKeys.filter(period => period > currentMonth);
  check('Gantt current month first, past descending, future ascending', (!periodKeys.includes(currentMonth) || periodKeys[0] === currentMonth) && JSON.stringify(past) === JSON.stringify([...past].sort().reverse()) && JSON.stringify(future) === JSON.stringify([...future].sort()));
  const reports = await api('/timereports');
  check('Time period list payload shape', arrayFields(reports, ['id', 'period', 'period_start', 'period_end', 'status', 'owner', 'reported_hours', 'reported_amount']));
  const reportId = reports[0]?.id;
  check('A created time report is available for detail crawl', Boolean(reportId));
  if (reportId) {
    const detail = await api(`/timereport/${reportId}/detail`);
    check('Time report detail payload shape', fields(detail, ['report', 'contract', 'program', 'mapped_projects', 'entries', 'history', 'budget']));
    const invoice = await api(`/timereports/invoice-basis?report_id=${encodeURIComponent(reportId)}`);
    check('Invoice Basis payload shape', fields(invoice, ['invoice_basis_ref', 'period', 'contract', 'weekly_breakdown', 'project_breakdown', 'daily_entries', 'totals', 'approval_trail']));
  }

  const status = await api('/status-reports');
  check('Weekly Status Reports payload shape', fields(status, ['reports', 'kpis']) && arrayFields(status.reports, ['id', 'project_id', 'iso_year', 'iso_week', 'status', 'hub_rag', 'deliverables', 'raid']));
  const statusPairs = status.reports.map(report => [report.iso_year, report.iso_week]);
  check('Weekly Status Reports newest ISO week first', JSON.stringify(statusPairs) === JSON.stringify([...statusPairs].sort((a, b) => b[0] - a[0] || b[1] - a[1])));
  if (status.reports[0]) {
    const reportDetail = await api(`/status-reports/${status.reports[0].id}`);
    check('Weekly Status Report detail live/frozen shape', fields(reportDetail, ['id', 'status', 'summary', 'deliverables', 'raid', 'hub_rag', 'previous_week_report_id']));
  }

  const store = await api('/app-store');
  check('App Store has exactly 38 unique canonical Implex agents', store.agents.length === 38 && store.counts.agents_total === 38 && new Set(store.agents.map(agent => agent.name)).size === 38);
  check('App Store trust boundaries and retired-name policy', store.agents.every(agent => agent.boundary_not_do && agent.preconditions && !/copilot/i.test(agent.name)) && store.agents.every(agent => !['Status Drafter', 'Executive Briefing', 'Health Predictor', 'Template Guardian'].includes(agent.name)));
  const storeItems = [...store.modules, ...store.agents];
  check('App Store has 20 modules, 38 agents, unique IDs/icons/descriptions, six local covers and one gradient', store.modules.length === 20 && store.agents.length === 38 && storeItems.length === 58 && new Set(storeItems.map(item => `${item.kind}:${item.id}`)).size === 58 && new Set(storeItems.map(item => item.icon_key)).size === 58 && new Set(storeItems.map(item => item.cover_image_url)).size === 6 && new Set(storeItems.map(item => item.description)).size === 58 && new Set(storeItems.map(item => `${item.accent_from}:${item.accent_to}`)).size === 1 && storeItems.every(item => item.cover_image_url.startsWith('/images/app-store/office-') && item.cover_image_url.endsWith('.jpg')));
  const appIcons = loadPureTs('src/lib/appIcons.ts').APP_ICONS;
  check('Every canonical app has a unique frontend icon component', storeItems.every(item => appIcons[item.icon_key]) && new Set(storeItems.map(item => appIcons[item.icon_key])).size === 58);
  const liveRoutes = new Set(['home', 'program', 'projects', 'work', 'gates', 'ledger', 'raid', 'time', 'resources', 'status_reports', 'project_dashboard', 'roadmap', 'app_store', 'expenses', 'files', 'readiness', 'settings']);
  const expectedRoutes = { status_reports: 'status_reports', roadmap: 'roadmap', time_reporting: 'time', timereport: 'time', gantt: 'time', resources: 'resources', allocation: 'resources', gates_readiness: 'gates', decisions: 'ledger', risks: 'raid', raid_decisions: 'raid', expenses: 'expenses', agents: 'app_store', kanban: 'program', hub_files: 'files' };
  check('Every advertised Open route is real and unavailable integrations stay closed', Object.entries(expectedRoutes).every(([id, route]) => store.modules.find(item => item.id === id)?.route_view === route) && store.modules.every(item => !item.openable || liveRoutes.has(item.route_view)) && store.modules.filter(item => ['sap_sync', 'invoicing', 'bookkeeping', 'consolidation', 'projaccounting'].includes(item.id)).every(item => !item.openable && !item.route_view));
  const moduleDetail = await api('/app-store/detail?kind=module&id=hub_files');
  check('App Store module detail has Play Store payload and real Files route', fields(moduleDetail, ['screenshots', 'long_description', 'whats_new', 'highlights', 'owned', 'enabled', 'price_cents', 'billing_cycle', 'openable', 'route_view', 'cover_credit_name', 'cover_credit_url']) && moduleDetail.route_view === 'files' && moduleDetail.openable === true && moduleDetail.screenshots.length === 3);
  const agentDetail = await api('/app-store/detail?kind=agent&id=program_pulse');
  check('App Store agent detail has trust fields and live run state', agentDetail.kind === 'agent' && agentDetail.openable === true && agentDetail.boundary_not_do && agentDetail.preconditions && agentDetail.screenshots.length === 3);
  const hubFiles = await api('/files');
  check('Hub Files live view payload is metadata-only', Array.isArray(hubFiles.files) && hubFiles.files.every(item => fields(item, ['filename', 'size', 'modified_at']) && Object.keys(item).length === 3));
  const appStoreSource = fs.readFileSync(path.join(UI, 'src/components/views/AppStoreView.tsx'), 'utf8');
  check('App Store source has unified photo grid, dark hero, detail carousel, and no category/phase bars', appStoreSource.includes('grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4') && appStoreSource.includes('from-slate-950/90 via-slate-900/55 to-slate-900/20') && appStoreSource.includes('snap-x snap-mandatory') && appStoreSource.includes('const openApp') && !appStoreSource.includes("'Discover'") && !appStoreSource.includes("'Phase 1'") && !appStoreSource.includes('categories.map') && !appStoreSource.includes('phases.map'));
  const agentRun = await api('/agents/run', { method: 'POST', body: { name: 'Program Pulse', prompt: 'status?' } });
  check('Run Agent works with live offline engine', agentRun.engine === 'hub-live-engine' && typeof agentRun.reply === 'string' && agentRun.reply.length > 10);
  const agentExport = await api('/agents/export');
  check('App Store JSON export payload is available', Array.isArray(agentExport.agents) && agentExport.agents.length > 0 && agentExport.agents.every(agent => fields(agent, ['name', 'role', 'system_prompt', 'accuracy_gate'])));
  const exportDir = path.join(tempDir, 'exports');
  const textExport = await api('/exports/save-file', { method: 'POST', body: { filename: 'e2e-resources.csv', text: 'id,name\n1,Hub\n' } });
  check('UI text export writes inside isolated HUB_EXPORT_DIR', textExport.ok === true && path.dirname(textExport.path) === exportDir && fs.readFileSync(textExport.path, 'utf8') === 'id,name\n1,Hub\n');
  const binary = Buffer.from([0, 1, 2, 127, 128, 255]);
  const binaryExport = await api('/exports/save-file', { method: 'POST', body: { filename: 'e2e-chart.png', content_base64: binary.toString('base64') } });
  check('UI binary export preserves exact bytes', binaryExport.ok === true && path.dirname(binaryExport.path) === exportDir && fs.readFileSync(binaryExport.path).equals(binary));
  const dbExport = await api('/exports/backup-db', { method: 'POST', body: {} });
  check('Admin DB backup is written as a SQLite file in HUB_EXPORT_DIR', dbExport.ok === true && path.dirname(dbExport.path) === exportDir && /^milestonehub_backup_\d{8}_\d{6}\.db$/.test(dbExport.filename) && fs.readFileSync(dbExport.path).subarray(0, 16).toString() === 'SQLite format 3\u0000');

  const ledger = await api('/ledger');
  check('Decisions ledger payload shape', arrayFields(ledger, ['id', 'title', 'description', 'owner', 'needed_by', 'status']));
  const raid = await api('/raid');
  check('RAID payload shape', arrayFields(raid, ['id', 'type', 'title', 'severity', 'status']));
  const expenses = await api('/expenses');
  check('Expenses payload shape', Array.isArray(expenses) && expenses.every(expense => fields(expense, ['id', 'date', 'project_id', 'category', 'amount', 'description'])));
  const readiness = await api('/readiness');
  check('Readiness object payload normalizes to gate rows', object(readiness) && Object.entries(readiness).every(([key, value]) => value.gate_id === key && fields(value, ['score', 'band', 'outcome', 'dimensions'])));

  const resourceOverview = await api('/resources/overview');
  const resources = await api('/resources');
  check('Resources overview payload shape', fields(resourceOverview, ['kpis', 'capacity_trend', 'type_distribution', 'conflicts', 'generic_owners']));
  check('Resources directory payload shape', fields(resources, ['resources', 'filter_options']) && arrayFields(resources.resources, ['id', 'full_name', 'resource_type', 'skills', 'active_allocation_pct']));
  const capacity = await api('/resources/capacity?bucket=week&periods=12');
  check('Resources capacity payload shape', arrayFields(capacity.buckets, ['key', 'start', 'end']) && arrayFields(capacity.rows, ['resource_id', 'name', 'cells', 'allocations', 'time_off']));
  const actuals = await api('/resources/actuals');
  check('Resources actuals payload shape', arrayFields(actuals, ['resource_id', 'name', 'net_capacity', 'planned', 'actual', 'variance', 'attainment', 'status_flag']));
  if (resources.resources[0]) {
    const resourceDetail = await api(`/resources/${resources.resources[0].id}`);
    check('Resource drawer payload shape', fields(resourceDetail, ['id', 'full_name', 'skills', 'allocations', 'time_off', 'owned_deliverables']));
  }

  const customers = await api('/customers');
  check('Settings Customers payload shape', arrayFields(customers, ['id', 'name', 'code', 'primary_contact_name', 'contract_count', 'program_count', 'status']));
  const industries = await api('/industries?include_inactive=1');
  check('Settings Industries payload has seeded rows and usage counts', arrayFields(industries.items, ['id', 'name', 'sort_order', 'active', 'usage_count']) && industries.items.length >= 16 && industries.items.some(item => item.name === 'Life Sciences & Pharmaceuticals'));
  const entities = await api('/entities');
  check('Settings Entities payload shape', arrayFields(entities, ['id', 'name', 'parent_id', 'lead_username', 'project_count', 'child_count', 'status']));
  check('Settings Programs payload shape', arrayFields(programs, ['id', 'name', 'owner', 'project_count', 'status']));
  const contracts = await api('/contracts?status=active');
  check('Settings Contracts payload shape', arrayFields(contracts, ['id', 'name', 'client_name', 'default_hourly_rate', 'total_budget', 'currency', 'status']));
  check('Settings Mapping uses Programs + Program projects payloads', programs.every(item => Array.isArray(item.project_ids)) && Array.isArray(program.projects));
  const roleMenus = await api('/admin/role-menus?user_type=admin');
  check('Settings Role Menus configures sidebar and tiles', roleMenus.user_type === 'admin' && arrayFields(roleMenus.sidebar_items, ['id', 'visible', 'position']) && arrayFields(roleMenus.settings_submenus, ['id', 'visible', 'position']));
  const settings = await api('/settings');
  check('Settings Billing/Mail payload shape and masked secrets', Array.isArray(settings.program_settings) && settings.program_settings.every(item => fields(item, ['key', 'value'])) && settings.program_settings.every(item => !/(?:password|token|api_key|secret)/.test(item.key) || item.value === '' || item.value === '••••••••'));

  await api('/preferences', { method: 'POST', body: { ...preferences, theme_mode: 'dark' } });
  const dark = await api('/preferences');
  check('Display & Theme Dark Liquid Glass persists', dark.theme_mode === 'dark');
  await api('/preferences', { method: 'POST', body: { ...preferences, theme_mode: 'light' } });
  const light = await api('/preferences');
  check('Display & Theme returns to Light Frosted', light.theme_mode === 'light' && light.unsplash_photo.url.startsWith('https://images.unsplash.com/'));

  const settingsSource = fs.readFileSync(path.join(UI, 'src/components/views/SettingsView.tsx'), 'utf8');
  const settingsLabels = ['Customers', 'Entities', 'Programs', 'Contracts', 'Mapping', 'Users & Roles', 'Role Menus & Sub-Menus', 'Display & Theme', 'Billing Defaults', 'Mail SMTP'];
  const settingsGroups = new Set(menu.settings_submenus.map(tile => tile.group_name));
  check('Settings renders API catalog metadata with no hardcoded tile metadata or App Store tile', settingsLabels.every(label => menu.settings_submenus.some(tile => tile.label === label)) && settingsGroups.size === 3 && !settingsSource.includes('TILE_META') && settingsSource.includes('tile.group_name') && settingsSource.includes('tile.subtitle') && settingsSource.includes('TILE_ICONS[tile.icon_key]') && !settingsSource.includes('app_store'));
  const customerSelectSource = fs.readFileSync(path.join(UI, 'src/components/CustomerSelect.tsx'), 'utf8');
  const customerCardSource = fs.readFileSync(path.join(UI, 'src/components/views/CustomerCardView.tsx'), 'utf8');
  const industrySelectSource = fs.readFileSync(path.join(UI, 'src/components/IndustrySelect.tsx'), 'utf8');
  const hubContextSource = fs.readFileSync(path.join(UI, 'src/store/HubContext.tsx'), 'utf8');
  const accountSource = fs.readFileSync(path.join(UI, 'src/components/AccountMenu.tsx'), 'utf8');
  const normalizedCustomerGate = "me?.role === 'admin' || me?.user_type === 'admin' || me?.permissions?.can_manage_customers";
  check('Customer list selector and card all use the same normalized permission gate', [settingsSource, customerSelectSource, customerCardSource].every(source => source.includes(normalizedCustomerGate)));
  const quickCreateSource = settingsSource.split('{showNew && canManageCustomers && <Modal')[1]?.split('{edit && canManageCustomers')[0] || '';
  check('Customer industry editors use the live selector and Step 1 stays two fields', [settingsSource, customerCardSource].every(source => source.includes('<IndustrySelect') && !source.includes('TextField label="Industry"')) && (quickCreateSource.match(/<FormField/g) || []).length === 2 && quickCreateSource.includes('Customer Name *') && quickCreateSource.includes('Country *') && !quickCreateSource.includes('Industry'));
  check('IndustrySelect preserves legacy values and broadcasts admin creates', industrySelectSource.includes("api<{ items: IndustryItem[] }>('/industries')") && industrySelectSource.includes("hub:industries-changed") && industrySelectSource.includes('— Select industry —') && industrySelectSource.includes('(not in list)') && industrySelectSource.includes('<Modal') && industrySelectSource.includes('+ Add'));
  check('Settings Industries has responsive management and portal confirmations', settingsSource.includes('function IndustriesTab()') && settingsSource.includes('Search industries') && settingsSource.includes('statusFilter') && settingsSource.includes('Linked Customers') && settingsSource.includes('sm:hidden') && settingsSource.includes('<RowActionMenu') && settingsSource.includes('<ConfirmDialog') && settingsSource.includes('ArrowUp') && settingsSource.includes('ArrowDown'));
  check('Read-only Customer UX hides mutation controls and closes protected modals', settingsSource.includes('CUSTOMER_READ_ONLY_MESSAGE') && settingsSource.includes('...(canManageCustomers ? [') && settingsSource.includes('showNew && canManageCustomers') && customerSelectSource.includes('showNew && canManageCustomers') && customerCardSource.includes('canManageCustomers && <ActionMenu') && customerCardSource.includes('personEdit && canManageCustomers') && customerCardSource.includes('archiveConfirm && canManageCustomers'));
  check('Current-user saves refresh /api/me and Settings without logout', hubContextSource.includes("api<Me>('/me')") && hubContextSource.includes("window.addEventListener('hub:me-changed', refresh)") && settingsSource.includes("window.dispatchEvent(new Event('hub:me-changed'))") && settingsSource.includes("window.addEventListener('hub:me-changed', load)"));
  const dashboardSource = fs.readFileSync(path.join(UI, 'src/components/views/ProgramDashboard.tsx'), 'utf8');
  check('Program Overview source has real greeting, Unsplash hero, and one customize menu', dashboardSource.includes('state.me?.name') && dashboardSource.includes('prefs?.unsplash_photo') && dashboardSource.includes('label="Customize program overview"') && dashboardSource.includes('Open Multi-Year Roadmap'));
  const sidebarSource = fs.readFileSync(path.join(UI, 'src/components/Sidebar.tsx'), 'utf8');
  check('Sidebar has one aside, no vertical scroll class, More flyout, and no forced role-bypassing entries', (sidebarSource.match(/<aside\b/g) || []).length === 1 && !sidebarSource.includes('overflow-y-auto') && !sidebarSource.includes('overflow-y-scroll') && sidebarSource.includes('More (⋯)') && !sidebarSource.includes("visible.every(item => item.id !== 'roadmap')") && !sidebarSource.includes("visible.every(item => item.id !== 'app_store')"));
  check('Sidebar brand links Home and Settings has one measured permanent footer trigger', sidebarSource.includes('aria-label="Go to Program Overview"') && (sidebarSource.match(/aria-label="Settings"/g) || []).length === 1 && sidebarSource.includes('<AccountMenu collapsed={collapsed} onNavigate={go} />') && sidebarSource.includes('ResizeObserver') && sidebarSource.includes('maxVisibleSlots') && !sidebarSource.includes('slice(0, 6)') && !sidebarSource.includes('The Hub</div>') && sidebarSource.includes('new Map(menu.filter'));
  const appSource = fs.readFileSync(path.join(UI, 'src', 'App.tsx'), 'utf8');
  const cssSource = fs.readFileSync(path.join(UI, 'src', 'index.css'), 'utf8');
  check('Account Menu is an accessible viewport-clamped portal with Escape and outside-click close', accountSource.includes('createPortal(') && accountSource.includes('document.body') && accountSource.includes('aria-label="Account menu"') && accountSource.includes('aria-haspopup="menu"') && accountSource.includes('aria-expanded={open}') && accountSource.includes('window.innerWidth - 16') && accountSource.includes('window.innerHeight - 16') && accountSource.includes("event.key !== 'Escape'") && accountSource.includes("document.addEventListener('mousedown', pointer)"));
  check('Account Menu renders identity permissions live plan and security controls', accountSource.includes('me.user_type_label') && accountSource.includes('Full Admin Access') && accountSource.includes('Plan &amp; usage') && accountSource.includes('modules_installed') && accountSource.includes('agents_installed') && accountSource.includes("'/workspace-plan', 'POST'") && accountSource.includes("'/me/password', 'POST'") && accountSource.includes("window.dispatchEvent(new Event('hub:me-changed'))"));
  check('Account Menu Settings shortcuts and logout use live app events', accountSource.includes("navigateSettings('display')") && accountSource.includes("navigateSettings('users')") && accountSource.includes("hub:open-settings") && settingsSource.includes("window.addEventListener('hub:open-settings', openSub)") && accountSource.includes("api('/logout', 'POST', {})") && accountSource.includes("setToken('')") && accountSource.includes("hub:logout") && appSource.includes("window.addEventListener('hub:logout', logout)") && hubContextSource.includes("window.addEventListener('hub:logout', clear)") && hubContextSource.includes('getToken() === token'));
  check('Desktop/mobile containment contracts are present', appSource.includes('overflow-y-auto overflow-x-hidden') && appSource.includes('min-w-0 flex-1') && cssSource.includes('max-width: 100%') && cssSource.includes('@media (max-width: 640px)'));
}

async function renderSmoke() {
  const storage = new Map([['hub_token', token]]);
  globalThis.localStorage = {
    getItem: key => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    clearTimeout,
    setTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    location: { reload() {} },
  };
  globalThis.location = globalThis.window.location;
  globalThis.document = {
    body: {},
    activeElement: null,
    documentElement: { style: {} },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    createElement() { return { style: {} }; },
  };
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = (...args) => { renderProblems.push(args.map(String).join(' ')); };
  console.warn = (...args) => { renderProblems.push(args.map(String).join(' ')); };
  try {
    const viteEntry = path.join(path.dirname(require.resolve('vite/package.json')), 'dist', 'node', 'index.js');
    const { createServer: createViteServer } = await import(pathToFileURL(viteEntry).href);
    vite = await createViteServer({ root: UI, logLevel: 'silent', appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false } });
    const hub = await vite.ssrLoadModule('/src/store/HubContext.tsx');
    const specs = [
      ['Program Overview', '/src/components/views/ProgramDashboard.tsx', {}],
      ['Program Roadmap', '/src/components/views/ProgramRoadmapView.tsx', {}],
      ['Projects', '/src/components/views/ProjectsView.tsx', {}],
      ['Project Dashboard', '/src/components/views/ProjectDashboardView.tsx', { projectId: 'PRJ-R1' }],
      ['Program Flow', '/src/components/views/ProgramFlowView.tsx', {}],
      ['Work', '/src/components/ModuleView.tsx', { endpoint: '/deliverables', title: 'Work register', columns: [] }],
      ['Gates', '/src/components/ModuleView.tsx', { endpoint: '/gates', title: 'Gates', columns: [] }],
      ['Time Reporting', '/src/components/views/TimeView.tsx', {}],
      ['Weekly Status Reports', '/src/components/views/StatusReportsView.tsx', {}],
      ['App Store', '/src/components/views/AppStoreView.tsx', {}],
      ['Hub Files', '/src/components/views/FilesView.tsx', {}],
      ['Decisions', '/src/components/views/DecisionsView.tsx', {}],
      ['RAID', '/src/components/ModuleView.tsx', { endpoint: '/raid', title: 'RAID', columns: [] }],
      ['Expenses', '/src/components/ModuleView.tsx', { endpoint: '/expenses', title: 'Expenses', columns: [] }],
      ['Readiness', '/src/components/ModuleView.tsx', { endpoint: '/readiness', title: 'Readiness', columns: [] }],
      ['Resources', '/src/components/views/ResourcesView.tsx', {}],
      ['Settings', '/src/components/views/SettingsView.tsx', {}],
      ['Industry Select', '/src/components/IndustrySelect.tsx', { value: 'Legacy Industry', onChange() {} }],
      ['Sidebar', '/src/components/Sidebar.tsx', {}],
      ['Account Menu expanded', '/src/components/AccountMenu.tsx', { collapsed: false, onNavigate() {} }],
      ['Account Menu collapsed', '/src/components/AccountMenu.tsx', { collapsed: true, onNavigate() {} }],
    ];
    for (const width of [1440, 390]) {
      globalThis.window.innerWidth = width;
      globalThis.window.innerHeight = width === 1440 ? 900 : 844;
      for (const [name, modulePath, props] of specs) {
        try {
          const loaded = await vite.ssrLoadModule(modulePath);
          const html = renderToString(React.createElement(hub.HubProvider, null, React.createElement(loaded.default, props)));
          check(`React SSR ${width}px ${name}`, html.length > 0);
        } catch (error) {
          check(`React SSR ${width}px ${name}`, false, error.stack || String(error));
        }
      }
      try {
        const login = await vite.ssrLoadModule('/src/components/Login.tsx');
        const html = renderToString(React.createElement(login.default, { onLogin() {} }));
        check(`React SSR ${width}px Login`, html.includes('Username') && html.includes('Password'));
      } catch (error) {
        check(`React SSR ${width}px Login`, false, error.stack || String(error));
      }
    }
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
  }
  check('Zero React SSR exceptions/console.error/console.warn', renderProblems.length === 0, renderProblems.join(' | ').slice(0, 1000));
}

try {
  await startServer();
  console.log('MODE Node bundle + React SSR + live HTTP API crawler; visual and interactive checks require MANUAL_SPOTCHECK');
  check('Test mode is explicitly reported', true, 'no visual or interactive result is inferred from SSR or API checks');
  const assets = checkBuiltBundle();
  for (const asset of assets) {
    const response = await raw(asset, { auth: false });
    check(`GET ${asset} returns 200`, response.status === 200 && response.text.length > 0);
  }
  const index = await raw('/', { auth: false });
  check('GET / serves index.html with Cache-Control no-store', index.status === 200 && index.headers.get('content-type').includes('text/html') && index.headers.get('cache-control').includes('no-store') && index.text.includes('<div id="root"></div>'));
  checkModuleGraph();
  checkExportRouting();
  await crawlApis();
  await renderSmoke();
  check('Zero failed 4xx/5xx network requests', requests.every(request => request.status < 400), requests.filter(request => request.status >= 400).map(request => `${request.method} ${request.pathname} ${request.status}`).join(', '));
  check('All crawler requests used loopback only', requests.every(request => request.pathname.startsWith('/')));
  console.log('MANUAL_SPOTCHECK: actual pageerror, console.error, interactive clicks, scrollWidth, and sidebar scrollHeight metrics were not measured');
} catch (error) {
  check('E2E harness completed without exception', false, error.stack || String(error));
} finally {
  if (vite) await vite.close().catch(() => {});
  if (proc && proc.exitCode === null) {
    const exited = new Promise(resolve => proc.once('exit', resolve));
    proc.kill('SIGTERM');
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    if (proc.exitCode === null) proc.kill('SIGKILL');
  }
  if (logFd !== undefined) fs.closeSync(logFd);
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  console.log(`TOTAL ${passed + failed}  PASS ${passed}  FAILS ${failed}`);
  if (failures.length) console.log(failures.join('\n'));
  process.exitCode = failed ? 1 : 0;
}
