"""Database schema and seed data for the Milestone Hub control center."""
import hashlib
import json
import sqlite3

SCHEMA = """
CREATE TABLE IF NOT EXISTS workstreams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    lead TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phase TEXT NOT NULL,
    scheduled_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'upcoming',
    chair TEXT NOT NULL,
    entry_criteria TEXT NOT NULL,
    exit_criteria TEXT NOT NULL,
    outcome TEXT,
    decided_date TEXT
);

CREATE TABLE IF NOT EXISTS deliverables (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    workstream_id TEXT NOT NULL REFERENCES workstreams(id),
    owner TEXT NOT NULL,
    gate_id TEXT NOT NULL REFERENCES gates(id),
    state TEXT NOT NULL DEFAULT 'not_started',
    due_date TEXT NOT NULL,
    verified_by TEXT,
    verified_date TEXT,
    evidence_ref TEXT,
    dependency_ids TEXT NOT NULL DEFAULT '[]',
    grade TEXT NOT NULL DEFAULT '',
    responsible_user TEXT NOT NULL DEFAULT '',
    project_id TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'medium',   -- low | medium | high
    dtype TEXT NOT NULL DEFAULT 'task',            -- task | milestone | document | report | other
    tags TEXT NOT NULL DEFAULT '',             -- comma-separated
    planned_hours REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS conditions (
    id TEXT PRIMARY KEY,
    gate_id TEXT NOT NULL REFERENCES gates(id),
    text TEXT NOT NULL,
    owner TEXT NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_date TEXT NOT NULL,
    reexamined_at_gate TEXT
);

CREATE TABLE IF NOT EXISTS decisions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    owner TEXT NOT NULL,
    raised_date TEXT NOT NULL,
    needed_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    blocks TEXT NOT NULL DEFAULT '',
    decision TEXT,
    decided_date TEXT
);

CREATE TABLE IF NOT EXISTS raid (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    severity TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    owner TEXT NOT NULL,
    raised_date TEXT NOT NULL,
    movement TEXT NOT NULL DEFAULT 'new'
);

CREATE TABLE IF NOT EXISTS kanban_columns (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    position INTEGER NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_modules (
    name TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS time_entries (
    id TEXT PRIMARY KEY,
    deliverable_id TEXT REFERENCES deliverables(id),
    owner TEXT NOT NULL,
    hours REAL NOT NULL,
    week TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    day TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS program_phases (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    legal_name TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    country_code TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    postal_code TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    org_number TEXT NOT NULL DEFAULT '',
    lei TEXT NOT NULL DEFAULT '',
    industry TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    logo_url TEXT NOT NULL DEFAULT '',
    logo_data TEXT NOT NULL DEFAULT '',
    logo_source TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    primary_contact_name TEXT NOT NULL DEFAULT '',
    primary_contact_email TEXT NOT NULL DEFAULT '',
    enrichment_sources TEXT NOT NULL DEFAULT '',
    enriched_at TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT, updated_at TEXT
);

CREATE TABLE IF NOT EXISTS customer_contacts (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    user_username TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    role_title TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    is_primary INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT,
    updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_customer_contacts_customer_id ON customer_contacts(customer_id);

CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL DEFAULT '',
    legal_name TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    parent_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
    lead_username TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    notes TEXT NOT NULL DEFAULT '',
    customer_id TEXT,
    created_at TEXT,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS contracts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    supplier_contract_id TEXT NOT NULL DEFAULT '',
    client_name TEXT NOT NULL DEFAULT '',
    customer_id TEXT,
    billing_email TEXT NOT NULL DEFAULT '',
    supplier_entity TEXT NOT NULL DEFAULT '',
    start_date TEXT, end_date TEXT,
    currency TEXT NOT NULL DEFAULT 'SEK',
    total_budget REAL NOT NULL DEFAULT 0,
    opening_remaining_budget REAL,
    default_hourly_rate REAL NOT NULL DEFAULT 0,
    default_task_label TEXT NOT NULL DEFAULT '',
    default_period_hours REAL NOT NULL DEFAULT 0,
    weekly_hours REAL NOT NULL DEFAULT 40,
    budget_manual_override INTEGER NOT NULL DEFAULT 0,
    overtime_rate REAL, standby_rate REAL, travel_rate REAL,
    worker_name TEXT NOT NULL DEFAULT '', worker_email TEXT NOT NULL DEFAULT '', worker_phone TEXT NOT NULL DEFAULT '', worker_color TEXT NOT NULL DEFAULT '',
    client_contact_name TEXT NOT NULL DEFAULT '', client_contact_email TEXT NOT NULL DEFAULT '', client_contact_phone TEXT NOT NULL DEFAULT '', client_contact_color TEXT NOT NULL DEFAULT '',
    supplier_contact_name TEXT NOT NULL DEFAULT '', supplier_contact_email TEXT NOT NULL DEFAULT '', supplier_contact_phone TEXT NOT NULL DEFAULT '', supplier_contact_color TEXT NOT NULL DEFAULT '',
    time_reporter_name TEXT NOT NULL DEFAULT '', time_reporter_email TEXT NOT NULL DEFAULT '', time_reporter_phone TEXT NOT NULL DEFAULT '', time_reporter_color TEXT NOT NULL DEFAULT '',
    time_reporter_same_as_worker INTEGER NOT NULL DEFAULT 1,
    notice_text TEXT NOT NULL DEFAULT '',
    allow_pdf_attachment INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT, updated_at TEXT
);

CREATE TABLE IF NOT EXISTS program_contracts (
    program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    is_primary INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (program_id, contract_id)
);

CREATE TABLE IF NOT EXISTS program_projects (
    id TEXT PRIMARY KEY,
    program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    created_at TEXT,
    UNIQUE (program_id, project_id)
);

CREATE TABLE IF NOT EXISTS programs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT,
    description TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    program_phase_id TEXT NOT NULL,
    sap_phase TEXT NOT NULL DEFAULT 'Discover',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'planned',
    light TEXT NOT NULL DEFAULT 'green',
    project_type TEXT NOT NULL DEFAULT 'template',
    charter_scope TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    quality TEXT NOT NULL DEFAULT 'green',
    cost TEXT NOT NULL DEFAULT 'green',
    time_kpi TEXT NOT NULL DEFAULT 'green',
    pm TEXT NOT NULL DEFAULT '',
    trend TEXT NOT NULL DEFAULT 'stable',
    program_id TEXT NOT NULL DEFAULT 'PRG-01',
    entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS program_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    light TEXT NOT NULL DEFAULT 'green',
    report_on TEXT NOT NULL DEFAULT 'deliverables'
);

CREATE TABLE IF NOT EXISTS mrf_dimensions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    weight INTEGER NOT NULL,
    position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mrf_criteria (
    id TEXT PRIMARY KEY,
    dimension_id TEXT NOT NULL REFERENCES mrf_dimensions(id),
    statement TEXT NOT NULL,
    measure_type TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    thresholds TEXT NOT NULL DEFAULT '{}',
    source TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS mrf_evidence (
    gate_id TEXT NOT NULL REFERENCES gates(id),
    criterion_id TEXT NOT NULL REFERENCES mrf_criteria(id),
    value TEXT NOT NULL DEFAULT '',
    as_at TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    override TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (gate_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS mistral_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    api_key TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT 'mistral-large-latest',
    base_url TEXT NOT NULL DEFAULT 'https://api.mistral.ai/v1',
    enabled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS project_sap_phases (
    project_id TEXT NOT NULL REFERENCES projects(id),
    phase TEXT NOT NULL,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, phase)
);


CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    date TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'other',
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'EUR',
    description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS time_reports (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',   -- draft | approved
    comment TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS deliverable_snapshots (
    id TEXT PRIMARY KEY,
    snapshot_date TEXT NOT NULL,
    program_id TEXT,
    total_count INTEGER NOT NULL,
    completed_count INTEGER NOT NULL,
    remaining_count INTEGER NOT NULL,
    unverified_count INTEGER NOT NULL DEFAULT 0,
    UNIQUE (snapshot_date, program_id)
);

CREATE TABLE IF NOT EXISTS invoice_basis_log (
    id TEXT PRIMARY KEY,
    report_id TEXT NOT NULL REFERENCES time_reports(id) ON DELETE CASCADE,
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    cover_note TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL,
    via TEXT NOT NULL DEFAULT 'outbox',
    sent_by TEXT NOT NULL,
    sent_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weekly_status_reports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    program_id TEXT REFERENCES programs(id) ON DELETE SET NULL,
    iso_year INTEGER NOT NULL,
    iso_week INTEGER NOT NULL,
    week_label TEXT NOT NULL,
    week_start TEXT NOT NULL,
    week_end TEXT NOT NULL,
    lead_username TEXT NOT NULL DEFAULT '',
    lead_name TEXT NOT NULL DEFAULT '',
    hub_rag TEXT NOT NULL DEFAULT 'green' CHECK (hub_rag IN ('green','amber','red')),
    hub_rag_reason TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    overview_bullets_json TEXT NOT NULL DEFAULT '[]',
    results_achieved_json TEXT NOT NULL DEFAULT '[]',
    previewed_activities_json TEXT NOT NULL DEFAULT '[]',
    deliverables_snapshot_json TEXT,
    raid_snapshot_json TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','saved')),
    saved_at TEXT, saved_by TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (project_id, iso_year, iso_week)
);
CREATE INDEX IF NOT EXISTS idx_wsr_week ON weekly_status_reports(iso_year DESC, iso_week DESC);
CREATE INDEX IF NOT EXISTS idx_wsr_project ON weekly_status_reports(project_id);

CREATE TABLE IF NOT EXISTS roadmap_tracks (
    id TEXT PRIMARY KEY, program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    name TEXT NOT NULL, color TEXT NOT NULL, default_milestone_type TEXT NOT NULL DEFAULT 'go_live', position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS roadmap_releases (
    id TEXT PRIMARY KEY, program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    code TEXT NOT NULL, release_date TEXT NOT NULL, label TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS roadmap_waves (
    id TEXT PRIMARY KEY, program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES roadmap_tracks(id) ON DELETE CASCADE,
    release_id TEXT REFERENCES roadmap_releases(id) ON DELETE SET NULL,
    name TEXT NOT NULL, date_mode TEXT NOT NULL DEFAULT 'auto',
    start_date_override TEXT DEFAULT '', go_live_date_override TEXT DEFAULT '',
    milestone_type TEXT NOT NULL DEFAULT 'go_live', show_project_callout INTEGER NOT NULL DEFAULT 1,
    color_override TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS roadmap_wave_projects (
    wave_id TEXT NOT NULL REFERENCES roadmap_waves(id) ON DELETE CASCADE,
    program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (wave_id, project_id),
    UNIQUE (program_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_rt_prog ON roadmap_tracks(program_id, position);
CREATE INDEX IF NOT EXISTS idx_rr_prog ON roadmap_releases(program_id, release_date);
CREATE INDEX IF NOT EXISTS idx_rw_prog ON roadmap_waves(program_id, track_id);
CREATE INDEX IF NOT EXISTS idx_rwp ON roadmap_wave_projects(program_id, project_id);

CREATE TABLE IF NOT EXISTS roadmap_settings (
    program_id TEXT PRIMARY KEY REFERENCES programs(id) ON DELETE CASCADE,
    start_year INTEGER NOT NULL DEFAULT (CAST(strftime('%Y', 'now') AS INTEGER)),
    length_years INTEGER NOT NULL DEFAULT 5 CHECK (length_years BETWEEN 1 AND 12),
    snap_unit TEXT NOT NULL DEFAULT 'month' CHECK (snap_unit IN ('month','quarter')),
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS roadmap_items (
    id TEXT PRIMARY KEY,
    program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES roadmap_tracks(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK (item_type IN ('wave','project','milestone','go_live')),
    title TEXT NOT NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    gate_id TEXT REFERENCES gates(id) ON DELETE SET NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    lane_row INTEGER NOT NULL DEFAULT 0,
    color_override TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS roadmap_dependencies (
    id TEXT PRIMARY KEY,
    program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    source_item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
    target_item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
    dependency_type TEXT NOT NULL DEFAULT 'FS' CHECK (dependency_type IN ('FS','SS','FF','SF')),
    label TEXT NOT NULL DEFAULT '',
    created_at TEXT,
    UNIQUE (source_item_id, target_item_id)
);
CREATE INDEX IF NOT EXISTS idx_ri ON roadmap_items(program_id, track_id);
CREATE INDEX IF NOT EXISTS idx_rdep ON roadmap_dependencies(program_id, source_item_id, target_item_id);

CREATE TABLE IF NOT EXISTS user_preferences (
    username TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
    theme_mode TEXT NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light','dark','system')),
    background_preset TEXT NOT NULL DEFAULT 'icy_blue',
    glass_intensity TEXT NOT NULL DEFAULT 'balanced' CHECK (glass_intensity IN ('subtle','balanced','deep')),
    accent_color TEXT NOT NULL DEFAULT '#2563EB',
    dashboard_config_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS nav_catalog (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    icon_key TEXT NOT NULL DEFAULT '',
    default_pinned INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL,
    requires_module TEXT NOT NULL DEFAULT '',
    requires_perm TEXT NOT NULL DEFAULT '',
    admin_only INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings_catalog (
    id TEXT PRIMARY KEY,
    group_name TEXT NOT NULL,
    label TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    icon_key TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL,
    admin_only INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_menu_configs (
    user_type TEXT PRIMARY KEY CHECK (user_type IN ('admin','program_manager','consultant','client_stakeholder','viewer')),
    sidebar_items_json TEXT NOT NULL,
    settings_submenus_json TEXT NOT NULL,
    updated_at TEXT, updated_by TEXT
);

CREATE TABLE IF NOT EXISTS project_entities (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    is_primary INTEGER NOT NULL DEFAULT 0,
    created_at TEXT,
    PRIMARY KEY (project_id, entity_id)
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS week_status (
    owner TEXT NOT NULL,
    week TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',   -- draft | submitted | approved
    PRIMARY KEY (owner, week)
);

CREATE TABLE IF NOT EXISTS project_org (
    project_id TEXT NOT NULL REFERENCES projects(id),
    username TEXT NOT NULL REFERENCES users(username),
    stream TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'stream',   -- pm | staff | stream
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (project_id, username)
);

CREATE TABLE IF NOT EXISTS wbs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    parent_id TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS error_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    level TEXT NOT NULL,
    source TEXT NOT NULL,
    message TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    synced INTEGER NOT NULL DEFAULT 0,
    device TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS resources (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    username TEXT UNIQUE,
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    role_title TEXT NOT NULL DEFAULT '',
    resource_type TEXT NOT NULL DEFAULT 'internal' CHECK (resource_type IN ('internal','system_integrator','vendor','contractor')),
    vendor_org TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '',
    site_name TEXT NOT NULL DEFAULT '',
    weekly_capacity_hours REAL NOT NULL DEFAULT 40.0,
    hourly_cost_rate REAL,
    hourly_bill_rate REAL,
    currency TEXT NOT NULL DEFAULT 'SEK',
    avatar_color TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','onboarding','offboarded')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS resource_skills (
    id TEXT PRIMARY KEY,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    skill_name TEXT NOT NULL,
    proficiency INTEGER NOT NULL DEFAULT 2 CHECK (proficiency IN (1,2,3)),
    UNIQUE (resource_id, skill_name)
);
CREATE TABLE IF NOT EXISTS resource_allocations (
    id TEXT PRIMARY KEY,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    program_id TEXT,
    project_id TEXT,
    role_on_project TEXT NOT NULL DEFAULT '',
    allocation_type TEXT NOT NULL DEFAULT 'hard' CHECK (allocation_type IN ('hard','soft')),
    input_mode TEXT NOT NULL DEFAULT 'pct' CHECK (input_mode IN ('pct','hours')),
    allocation_pct REAL,
    hours_per_week REAL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','planned','ended')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS resource_time_off (
    id TEXT PRIMARY KEY,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    hours_per_day REAL NOT NULL DEFAULT 8.0,
    reason_type TEXT NOT NULL DEFAULT 'vacation' CHECK (reason_type IN ('vacation','holiday','leave','training','other')),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT
);

CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    project_id TEXT NOT NULL DEFAULT '',
    skills TEXT NOT NULL DEFAULT ''          -- comma-separated skills for allocation grid search
);

CREATE TABLE IF NOT EXISTS gate_reports (
    gate_id TEXT PRIMARY KEY REFERENCES gates(id),
    logo TEXT NOT NULL DEFAULT '',
    logo_name TEXT NOT NULL DEFAULT '',
    front_title TEXT NOT NULL DEFAULT '',
    front_description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS milestones (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    sort_key TEXT NOT NULL,
    title TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS shares (
    token TEXT PRIMARY KEY,
    deliverable_id TEXT NOT NULL REFERENCES deliverables(id),
    created TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS task_integrations (
    provider TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    token TEXT NOT NULL DEFAULT '',
    list_id TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ai_agents (
    name TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    owner TEXT NOT NULL,
    grounding TEXT NOT NULL DEFAULT '',
    accuracy_gate REAL NOT NULL DEFAULT 90.0,
    enabled INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_purchases (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('module','agent')),
    item_id TEXT NOT NULL,
    buyer TEXT NOT NULL,
    price_cents INTEGER NOT NULL DEFAULT 0,
    billing_cycle TEXT NOT NULL DEFAULT 'included',
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_app_purchases_item ON app_purchases(kind, item_id, created_at);

CREATE TABLE IF NOT EXISTS doc_repo (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    provider TEXT NOT NULL DEFAULT 'teams',
    webhook_url TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS evidence (
    id TEXT PRIMARY KEY,
    deliverable_id TEXT NOT NULL REFERENCES deliverables(id),
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    citation TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'missing',
    checked_date TEXT NOT NULL
);
"""

MOKAFOR_ADMIN_MIGRATION = "001_promote_mokafor_to_admin"
ADMIN_SIDEBAR_MIGRATION = "002_align_admin_sidebar_menu"
INDUSTRIES_SEED_MIGRATION = "003_seed_industries"
INDUSTRIES_MENU_MIGRATION = "004_register_industries_settings"
BATCH1_MIGRATION = "005_identity_and_working_time"

SWEDISH_HOLIDAYS = [
    ("2026-01-01", "New Year's Day", 0),
    ("2026-01-06", "Epiphany", 0),
    ("2026-04-03", "Good Friday", 0),
    ("2026-04-06", "Easter Monday", 0),
    ("2026-05-01", "Labour Day", 0),
    ("2026-05-14", "Ascension Day", 0),
    ("2026-06-06", "National Day of Sweden", 0),
    ("2026-06-19", "Midsummer Eve", 1),
    ("2026-06-20", "Midsummer Day", 0),
    ("2026-10-31", "All Saints' Day", 0),
    ("2026-12-24", "Christmas Eve", 1),
    ("2026-12-25", "Christmas Day", 0),
    ("2026-12-26", "Boxing Day", 0),
    ("2026-12-31", "New Year's Eve", 1),
    ("2027-01-01", "New Year's Day", 0),
    ("2027-01-06", "Epiphany", 0),
    ("2027-03-26", "Good Friday", 0),
    ("2027-03-29", "Easter Monday", 0),
    ("2027-05-01", "Labour Day", 0),
    ("2027-05-06", "Ascension Day", 0),
    ("2027-06-06", "National Day of Sweden", 0),
    ("2027-06-25", "Midsummer Eve", 1),
    ("2027-06-26", "Midsummer Day", 0),
    ("2027-11-06", "All Saints' Day", 0),
    ("2027-12-24", "Christmas Eve", 1),
    ("2027-12-25", "Christmas Day", 0),
    ("2027-12-26", "Boxing Day", 0),
    ("2027-12-31", "New Year's Eve", 1),
]

INDUSTRIES_SEED = [
    "Life Sciences & Pharmaceuticals",
    "Manufacturing & Industrial",
    "Energy & Utilities",
    "Retail & Consumer Goods",
    "Financial Services",
    "Technology & Software",
    "Telecom & Media",
    "Logistics & Transport",
    "Healthcare",
    "Chemicals",
    "Automotive",
    "Aerospace & Defense",
    "Construction & Engineering",
    "Food & Beverage",
    "Professional Services",
    "Public Sector",
]

INDUSTRIES_TABLE_SQL = """CREATE TABLE IF NOT EXISTS industries (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
)"""


def _industry_id(name):
    digest = hashlib.md5(name.casefold().encode("utf-8"), usedforsecurity=False).hexdigest()[:10].upper()
    return "IND-" + digest


def migrate_mokafor_admin(db: sqlite3.Connection):
    db.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    if db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (MOKAFOR_ADMIN_MIGRATION,)).fetchone():
        return False
    cursor = db.execute("""UPDATE users SET
        role='admin',
        user_type='admin',
        can_time_report=1,
        can_approve_time=1,
        can_expenses=1,
        can_manage_contracts=1,
        can_manage_customers=1,
        can_edit_work=1
        WHERE username='mokafor'""")
    if cursor.rowcount != 1:
        return False
    db.execute("INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)", (MOKAFOR_ADMIN_MIGRATION,))
    return True


NAV_CATALOG_SEED = [
    ("home", "Program Overview", "home", 1, 0, "", "", 0),
    ("roadmap", "Program Roadmap", "roadmap", 1, 1, "roadmap", "", 0),
    ("program", "Program Kanban", "program", 1, 2, "kanban", "", 0),
    ("projects", "Projects", "projects", 1, 3, "", "", 0),
    ("work", "Deliverables", "work", 1, 4, "", "", 0),
    ("gates", "Gates", "gates", 1, 5, "gates_readiness", "", 0),
    ("time", "Time Reporting", "time", 1, 6, "time_reporting", "can_time_report", 0),
    ("status_reports", "Status Reports", "status", 1, 7, "status_reports", "", 0),
    ("app_store", "App Store", "app_store", 1, 8, "", "", 0),
    ("ledger", "Decisions", "ledger", 0, 9, "decisions", "", 0),
    ("raid", "RAID", "raid", 0, 10, "risks", "", 0),
    ("expenses", "Expenses", "expenses", 0, 11, "expenses", "can_expenses", 0),
    ("resources", "Resources", "resources", 0, 12, "resources", "", 0),
    ("readiness", "Readiness", "readiness", 0, 13, "gates_readiness", "", 0),
    ("files", "Hub Files", "files", 0, 14, "hub_files", "", 0),
    ("settings", "Settings", "settings", 0, 15, "", "", 0),
]

SETTINGS_CATALOG_SEED = [
    ("customers", "Organization", "Customers", "Accounts & web lookup", "customers", 0, 0),
    ("industries", "Organization", "Industries", "Shared customer classifications", "industries", 1, 0),
    ("entities", "Organization", "Entities", "Markets & plants", "entities", 2, 0),
    ("programs", "Organization", "Programs", "Portfolios & types", "programs", 3, 0),
    ("contracts", "Organization", "Contracts", "Rates & budgets", "contracts", 4, 0),
    ("mapping", "Organization", "Mapping", "Program-project links", "mapping", 5, 0),
    ("users", "Access & Navigation", "Users & Roles", "User types & capabilities", "users", 6, 1),
    ("role_menus", "Access & Navigation", "Role Menus & Sub-Menus", "Sidebar & tiles per role", "role_menus", 7, 1),
    ("display", "Display & System", "Display & Theme", "Light, Dark, background & Unsplash", "display", 8, 0),
    ("billing", "Display & System", "Billing Defaults", "Currency & notices", "billing", 9, 0),
    ("mail", "Display & System", "Mail SMTP", "Email server setup", "mail", 10, 1),
    ("mistral", "Display & System", "Mistral AI", "API key, model & Hub chat", "mistral", 11, 1),
]

ROLE_MENU_SEEDS = {
    "admin": {
        "sidebar": tuple(row[0] for row in NAV_CATALOG_SEED if row[0] != "files"),
        "settings": tuple(row[0] for row in SETTINGS_CATALOG_SEED),
    },
    "program_manager": {
        "sidebar": ("home", "roadmap", "program", "projects", "work", "gates", "time", "status_reports", "app_store", "settings"),
        "settings": ("customers", "entities", "programs", "contracts", "mapping", "display", "billing"),
    },
    "consultant": {
        "sidebar": ("home", "roadmap", "program", "projects", "work", "time", "status_reports", "app_store", "settings"),
        "settings": ("customers", "entities", "programs", "contracts", "mapping", "display"),
    },
    "client_stakeholder": {
        "sidebar": ("home", "roadmap", "status_reports", "gates", "raid"),
        "settings": ("display",),
    },
    "viewer": {
        "sidebar": ("home", "roadmap", "status_reports"),
        "settings": ("display",),
    },
}


def migrate_admin_sidebar(db: sqlite3.Connection):
    db.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    if db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (ADMIN_SIDEBAR_MIGRATION,)).fetchone():
        return False
    for item_id, label, icon_key, default_pinned, position, requires_module, requires_perm, admin_only in NAV_CATALOG_SEED:
        db.execute("""UPDATE nav_catalog SET label=?, icon_key=?, default_pinned=?, position=?,
            requires_module=?, requires_perm=?, admin_only=? WHERE id=?""",
                   (label, icon_key, default_pinned, position, requires_module, requires_perm, admin_only, item_id))
    module_columns = {row[1] for row in db.execute("PRAGMA table_info(app_modules)")}
    module_rows = db.execute("SELECT name, id, enabled FROM app_modules").fetchall() if "id" in module_columns else db.execute("SELECT name, name AS id, enabled FROM app_modules").fetchall()
    for item in NAV_CATALOG_SEED:
        required = item[5]
        if not required:
            continue
        module = next((row for row in module_rows if required in (row["name"], row["id"]) or f"module_{required}" in (row["name"], row["id"])), None)
        if module:
            canonical_key = module["name"]
            db.execute("UPDATE app_modules SET id=? WHERE name=?", (canonical_key, canonical_key))
            db.execute("UPDATE nav_catalog SET requires_module=? WHERE id=?", (canonical_key, item[0]))
    role = db.execute("SELECT sidebar_items_json FROM role_menu_configs WHERE user_type='admin'").fetchone()
    if not role:
        return False
    stored = _stored_items(role["sidebar_items_json"] if "sidebar_items_json" in role.keys() else role[0])
    by_id = {item["id"]: item for item in stored}
    primary_ids = {item[0] for item in NAV_CATALOG_SEED if item[3] and item[0] != "settings"}
    normalized = []
    for item_id, _label, _icon, _default_pinned, position, _module, _perm, _admin_only in NAV_CATALOG_SEED:
        previous = by_id.get(item_id, {})
        item = dict(previous)
        item["id"] = item_id
        item["position"] = position
        item["visible"] = bool(previous.get("visible", item_id in ROLE_MENU_SEEDS["admin"]["sidebar"]))
        item["pinned"] = bool(previous.get("pinned", False))
        if item_id in primary_ids:
            item["visible"] = True
            item["pinned"] = True
        elif item_id == "files":
            item["visible"] = False
            item["pinned"] = False
        elif item_id == "settings":
            item["pinned"] = False
        else:
            item["pinned"] = False
        normalized.append(item)
    db.execute("UPDATE role_menu_configs SET sidebar_items_json=?, updated_at=CURRENT_TIMESTAMP WHERE user_type='admin'", (json.dumps(normalized),))
    db.execute("INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)", (ADMIN_SIDEBAR_MIGRATION,))
    return True


def migrate_industries(db: sqlite3.Connection):
    db.execute(INDUSTRIES_TABLE_SQL)
    db.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    if not db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (INDUSTRIES_SEED_MIGRATION,)).fetchone():
        if not db.execute("SELECT 1 FROM industries LIMIT 1").fetchone():
            db.executemany("""INSERT OR IGNORE INTO industries (id, name, sort_order, active, created_at, updated_at)
                VALUES (?,?,?,1,datetime('now'),datetime('now'))""",
                [(_industry_id(name), name, position) for position, name in enumerate(INDUSTRIES_SEED)])
        db.execute("INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)", (INDUSTRIES_SEED_MIGRATION,))
    next_order = db.execute("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM industries").fetchone()[0]
    legacy_names = db.execute("""SELECT DISTINCT industry FROM customers
        WHERE industry IS NOT NULL AND TRIM(industry)<>'' ORDER BY industry COLLATE NOCASE""").fetchall()
    for row in legacy_names:
        name = str(row[0])
        cursor = db.execute("""INSERT OR IGNORE INTO industries (id, name, sort_order, active, created_at, updated_at)
            VALUES (?,?,?,1,datetime('now'),datetime('now'))""", (_industry_id(name), name, next_order))
        if cursor.rowcount:
            next_order += 1
    db.executemany("INSERT OR IGNORE INTO settings_catalog (id, group_name, label, subtitle, icon_key, position, admin_only) VALUES (?,?,?,?,?,?,?)", SETTINGS_CATALOG_SEED)
    for item_id, group_name, label, subtitle, icon_key, position, admin_only in SETTINGS_CATALOG_SEED:
        db.execute("""UPDATE settings_catalog SET group_name=?, label=?, subtitle=?, icon_key=?, position=?, admin_only=?
            WHERE id=?""", (group_name, label, subtitle, icon_key, position, admin_only, item_id))
    if db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (INDUSTRIES_MENU_MIGRATION,)).fetchone():
        return False
    role = db.execute("SELECT settings_submenus_json FROM role_menu_configs WHERE user_type='admin'").fetchone()
    if not role:
        return False
    stored = [dict(item) for item in _stored_items(role[0]) if item.get("id") != "industries"]
    stored_ids = {item["id"] for item in stored}
    for item_id, _group, _label, _subtitle, _icon, _position, _admin_only in SETTINGS_CATALOG_SEED:
        if item_id != "industries" and item_id not in stored_ids:
            stored.append({"id": item_id, "visible": item_id in ROLE_MENU_SEEDS["admin"]["settings"]})
    insert_at = next((index + 1 for index, item in enumerate(stored) if item.get("id") == "customers"), len(stored))
    stored.insert(insert_at, {"id": "industries", "visible": True})
    for position, item in enumerate(stored):
        item["position"] = position
        if item.get("id") == "industries":
            item["visible"] = True
    db.execute("UPDATE role_menu_configs SET settings_submenus_json=?, updated_at=CURRENT_TIMESTAMP WHERE user_type='admin'", (json.dumps(stored),))
    db.execute("INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)", (INDUSTRIES_MENU_MIGRATION,))
    return True


def migrate_batch1(db: sqlite3.Connection):
    db.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    user_columns = {row[1] for row in db.execute("PRAGMA table_info(users)")}
    for name, ddl in (
        ("first_name", "ALTER TABLE users ADD COLUMN first_name TEXT NOT NULL DEFAULT ''"),
        ("last_name", "ALTER TABLE users ADD COLUMN last_name TEXT NOT NULL DEFAULT ''"),
        ("employer_company", "ALTER TABLE users ADD COLUMN employer_company TEXT NOT NULL DEFAULT ''"),
        ("employer_entity_id", "ALTER TABLE users ADD COLUMN employer_entity_id TEXT"),
    ):
        if name not in user_columns:
            db.execute(ddl)
    entity_columns = {row[1] for row in db.execute("PRAGMA table_info(entities)")}
    if "customer_id" not in entity_columns:
        db.execute("ALTER TABLE entities ADD COLUMN customer_id TEXT")
    contract_columns = {row[1] for row in db.execute("PRAGMA table_info(contracts)")}
    for name, ddl in (
        ("contract_country", "ALTER TABLE contracts ADD COLUMN contract_country TEXT NOT NULL DEFAULT ''"),
        ("monthly_hours_json", "ALTER TABLE contracts ADD COLUMN monthly_hours_json TEXT NOT NULL DEFAULT '{}'"),
    ):
        if name not in contract_columns:
            db.execute(ddl)
    db.execute("""CREATE TABLE IF NOT EXISTS holiday_calendars (
        id TEXT PRIMARY KEY,
        country_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT,
        updated_at TEXT
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS public_holidays (
        id TEXT PRIMARY KEY,
        country_code TEXT NOT NULL COLLATE NOCASE,
        holiday_date TEXT NOT NULL,
        name TEXT NOT NULL,
        day_type TEXT NOT NULL DEFAULT 'full' CHECK (day_type IN ('full','half')),
        is_de_facto INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT,
        updated_at TEXT,
        UNIQUE (country_code, holiday_date, name)
    )""")
    db.execute("CREATE INDEX IF NOT EXISTS idx_public_holidays_country_date ON public_holidays(country_code, holiday_date, active)")
    applied = bool(db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (BATCH1_MIGRATION,)).fetchone())
    if not applied:
        for row in db.execute("SELECT username, name, first_name, last_name FROM users").fetchall():
            if str(row["first_name"] or "").strip() or str(row["last_name"] or "").strip():
                continue
            parts = str(row["name"] or "").strip().split()
            if not parts:
                continue
            first_name = parts[0]
            last_name = " ".join(parts[1:])
            db.execute("UPDATE users SET first_name=?, last_name=? WHERE username=?", (first_name, last_name, row["username"]))
        db.execute("INSERT OR IGNORE INTO holiday_calendars (id, country_code, name, active, created_at, updated_at) VALUES ('HC-SE','SE','Sweden',1,datetime('now'),datetime('now'))")
        db.executemany("""INSERT OR IGNORE INTO public_holidays
            (id, country_code, holiday_date, name, day_type, is_de_facto, active, created_at, updated_at)
            VALUES (?,?,?,?,'full',?,1,datetime('now'),datetime('now'))""",
            [("HOL-SE-" + holiday_date, "SE", holiday_date, name, de_facto) for holiday_date, name, de_facto in SWEDISH_HOLIDAYS])
        db.execute("INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)", (BATCH1_MIGRATION,))
    db.execute("""UPDATE contracts SET contract_country=UPPER(COALESCE(NULLIF((SELECT c.country_code FROM customers c WHERE c.id=contracts.customer_id), ''),
        CASE WHEN lower(COALESCE((SELECT c.country FROM customers c WHERE c.id=contracts.customer_id), '')) IN ('sweden','sverige','sverige ') THEN 'SE' ELSE '' END))
        WHERE contract_country=''""")
    return not applied


STARTER_ENTITY_SEEDS = [
    ("ENT-CHINA-PLANT", "China Plant", "CN-PLANT", "PRJ-R1"),
    ("ENT-GALLIN-PLANT", "Gallin Plant", "GALLIN-PLANT", "PRJ-R2"),
    ("ENT-WESTERN-EUROPE", "Western Europe Market", "WE-MARKET", "PRJ-R3"),
    ("ENT-NORTH-AMERICA", "North America Market", "NA-MARKET", "PRJ-R4"),
]


def _catalog_rows(db, table):
    cursor = db.execute(f"SELECT * FROM {table} ORDER BY position, id")
    names = [description[0] for description in cursor.description]
    unique = []
    seen = set()
    for values in cursor.fetchall():
        row = dict(zip(names, values))
        if row["id"] in seen:
            continue
        seen.add(row["id"])
        unique.append(row)
    return unique


def _stored_items(value):
    try:
        parsed = json.loads(value or "[]")
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, list):
        return []
    unique = []
    seen = set()
    for item in parsed:
        if not isinstance(item, dict) or not item.get("id") or item["id"] in seen:
            continue
        seen.add(item["id"])
        unique.append(item)
    return unique


def _default_role_config(db, user_type):
    if user_type not in ROLE_MENU_SEEDS:
        raise ValueError("invalid user_type")
    visible_sidebar = set(ROLE_MENU_SEEDS[user_type]["sidebar"])
    visible_settings = set(ROLE_MENU_SEEDS[user_type]["settings"])
    sidebar = [{"id": row["id"], "visible": row["id"] in visible_sidebar, "pinned": bool(row["default_pinned"] and row["id"] in visible_sidebar), "position": row["position"]} for row in _catalog_rows(db, "nav_catalog")]
    settings = [{"id": row["id"], "visible": row["id"] in visible_settings, "position": row["position"]} for row in _catalog_rows(db, "settings_catalog")]
    return sidebar, settings


WORKSPACE_PLAN_DEFAULTS = {
    "workspace_plan_name": "Self-Hosted · Pro",
    "workspace_plan_status": "active",
    "workspace_plan_cycle": "Annual",
    "workspace_plan_seats": "25",
    "workspace_plan_renewal": "",
    "workspace_plan_notes": "Includes Milestone Hub & Implex AI Fabric",
}


def seed_workspace_plan(db):
    db.executemany(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?,?)",
        list(WORKSPACE_PLAN_DEFAULTS.items()),
    )


def seed_menu_catalogs(db):
    db.executemany("INSERT OR IGNORE INTO nav_catalog (id, label, icon_key, default_pinned, position, requires_module, requires_perm, admin_only) VALUES (?,?,?,?,?,?,?,?)", NAV_CATALOG_SEED)
    db.execute("UPDATE nav_catalog SET position=15 WHERE id='settings' AND position=14 AND EXISTS (SELECT 1 FROM nav_catalog WHERE id='files') AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name=?)", (ADMIN_SIDEBAR_MIGRATION,))
    db.executemany("INSERT OR IGNORE INTO settings_catalog (id, group_name, label, subtitle, icon_key, position, admin_only) VALUES (?,?,?,?,?,?,?)", SETTINGS_CATALOG_SEED)
    for user_type in ROLE_MENU_SEEDS:
        if db.execute("SELECT 1 FROM role_menu_configs WHERE user_type=?", (user_type,)).fetchone():
            continue
        sidebar, settings = _default_role_config(db, user_type)
        db.execute("INSERT OR IGNORE INTO role_menu_configs (user_type, sidebar_items_json, settings_submenus_json) VALUES (?,?,?)", (user_type, json.dumps(sidebar), json.dumps(settings)))


def _migrate_role_items(catalog, stored, user_type, kind):
    catalog_by_id = {row["id"]: row for row in catalog}
    stored_map = {}
    ordered_ids = []
    for item in stored:
        item_id = item.get("id")
        if item_id in catalog_by_id and item_id not in stored_map:
            stored_map[item_id] = item
            ordered_ids.append(item_id)
    ordered_ids.extend(row["id"] for row in catalog if row["id"] not in stored_map)
    migrated = []
    for position, item_id in enumerate(ordered_ids):
        meta = catalog_by_id[item_id]
        previous = stored_map.get(item_id)
        if previous:
            visible = bool(previous.get("visible", True))
            pinned = bool(previous.get("pinned", meta.get("default_pinned", 0)))
        elif kind == "sidebar":
            visible = item_id in ("roadmap", "app_store", "settings") and user_type in ("admin", "program_manager", "consultant")
            pinned = bool(meta.get("default_pinned", 0) and visible)
        else:
            visible = item_id in ROLE_MENU_SEEDS[user_type]["settings"]
            pinned = False
        item = {"id": item_id, "visible": visible, "position": position}
        if kind == "sidebar":
            item["pinned"] = pinned
        migrated.append(item)
    return migrated


def migrate_menu_configs(db):
    legacy_row = db.execute("SELECT value FROM app_settings WHERE key='sidebar_menu_config'").fetchone()
    legacy_items = _stored_items(legacy_row[0]) if legacy_row else []
    admin_row = db.execute("SELECT updated_at FROM role_menu_configs WHERE user_type='admin'").fetchone()
    admin_sidebar_current = bool(admin_row and admin_row["updated_at"] and db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (ADMIN_SIDEBAR_MIGRATION,)).fetchone())
    admin_settings_current = bool(admin_row and admin_row["updated_at"] and db.execute("SELECT 1 FROM schema_migrations WHERE name=?", (INDUSTRIES_MENU_MIGRATION,)).fetchone())
    for user_type in ROLE_MENU_SEEDS:
        row = db.execute("SELECT * FROM role_menu_configs WHERE user_type=?", (user_type,)).fetchone()
        if not row:
            continue
        stored_sidebar = _stored_items(row["sidebar_items_json"])
        if user_type == "admin" and legacy_items and not row["updated_at"]:
            stored_sidebar = legacy_items
        sidebar = stored_sidebar if user_type == "admin" and admin_sidebar_current else _migrate_role_items(_catalog_rows(db, "nav_catalog"), stored_sidebar, user_type, "sidebar")
        stored_settings = _stored_items(row["settings_submenus_json"])
        settings = stored_settings if user_type == "admin" and admin_settings_current else _migrate_role_items(_catalog_rows(db, "settings_catalog"), stored_settings, user_type, "settings")
        db.execute("UPDATE role_menu_configs SET sidebar_items_json=?, settings_submenus_json=? WHERE user_type=?", (json.dumps(sidebar), json.dumps(settings), user_type))
    db.execute("DELETE FROM app_settings WHERE key='sidebar_menu_config'")


def reset_role_menu(db, user_type, kind=None, updated_by=""):
    if kind not in (None, "sidebar", "settings"):
        raise ValueError("invalid role menu kind")
    sidebar, settings = _default_role_config(db, user_type)
    if kind:
        row = db.execute("SELECT * FROM role_menu_configs WHERE user_type=?", (user_type,)).fetchone()
        if row:
            if kind == "sidebar":
                settings = _stored_items(row["settings_submenus_json"])
            else:
                sidebar = _stored_items(row["sidebar_items_json"])
    db.execute("INSERT OR REPLACE INTO role_menu_configs (user_type, sidebar_items_json, settings_submenus_json, updated_at, updated_by) VALUES (?,?,?,datetime('now'),?)", (user_type, json.dumps(sidebar), json.dumps(settings), updated_by))


def seed_starter_entities(db):
    for entity_id, name, code, project_id in STARTER_ENTITY_SEEDS:
        db.execute("INSERT OR IGNORE INTO entities (id, name, code, status, created_at, updated_at) VALUES (?,?,?,'active',datetime('now'),datetime('now'))", (entity_id, name, code))
        entity = db.execute("SELECT id FROM entities WHERE id=? OR name=? LIMIT 1", (entity_id, name)).fetchone()
        project = db.execute("SELECT entity_id FROM projects WHERE id=?", (project_id,)).fetchone()
        if not entity or not project:
            continue
        linked_entity_id = entity[0]
        primary = 0 if project["entity_id"] and project["entity_id"] != linked_entity_id else 1
        db.execute("INSERT OR IGNORE INTO project_entities (project_id, entity_id, is_primary, created_at) VALUES (?,?,?,datetime('now'))", (project_id, linked_entity_id, primary))
        db.execute("UPDATE projects SET entity_id=? WHERE id=? AND (entity_id IS NULL OR entity_id='')", (linked_entity_id, project_id))


def seed(db: sqlite3.Connection):
    cur = db.cursor()
    cur.execute("SELECT COUNT(*) FROM gates")
    if cur.fetchone()[0] > 0:
        return

    workstreams = [
        ("WS-CORE", "Core Template", "A. Reinhart"),
        ("WS-INT", "Integration", "M. Okafor"),
        ("WS-DATA", "Data Migration", "S. Lindqvist"),
        ("WS-CHANGE", "Change & Training", "L. Moreau"),
        ("WS-CUT", "Cutover & Go-Live", "D. Petrov"),
    ]
    cur.executemany("INSERT INTO workstreams VALUES (?,?,?)", workstreams)

    gates = [
        ("E-010", "Entry: Mobilization", "Entry", "2025-11-14", "passed", "R. Castellanos",
         "Charter signed; workstream leads named; register v1 published",
         "All WS leads confirmed; register has named owner per deliverable",
         "Passed unconditionally", "2025-11-14"),
        ("E-020", "Entry: Blueprint Sign-off", "Entry", "2026-01-30", "passed_with_conditions", "R. Castellanos",
         "Blueprint drafted by all workstreams; open questions logged",
         "Blueprint signed by process owners; top-10 risks have owners",
         "Passed with 3 enforced conditions", "2026-01-30"),
        ("E-030", "Entry: Fit-to-Standard Complete", "Entry", "2026-04-10", "in_progress", "R. Castellanos",
         "Fit workshops complete in all workstreams",
         "Gap register closed or dispositioned; config backlog sized",
         None, None),
        ("D-010", "Design: Solution Design Freeze", "Design", "2026-06-12", "upcoming", "R. Castellanos",
         "Design documents complete; integration contracts drafted",
         "Design freeze approved; no open critical design decisions",
         None, None),
        ("B-010", "Build: First Build Complete", "Build", "2026-09-04", "upcoming", "R. Castellanos",
         "Core configuration built in dev; unit tests passing",
         "Build demo passed; defect backlog < 20 open Sev1/2",
         None, None),
        ("T-010", "Test: SIT Entry", "Test", "2026-11-20", "upcoming", "R. Castellanos",
         "SIT environment ready; test scripts approved; data loaded",
         "SIT entry approved by QA lead and process owners",
         None, None),
        ("C-005", "Cutover: Go/No-Go", "Cutover", "2027-02-26", "upcoming", "R. Castellanos",
         "All cutover rehearsals done; rollback plan tested; readiness evidence complete",
         "Named Gate Chair decides go/no-go on assembled evidence",
         None, None),
    ]
    cur.executemany("INSERT INTO gates VALUES (?,?,?,?,?,?,?,?,?,?)", gates)

    cur.executemany("INSERT OR IGNORE INTO gates VALUES (?,?,?,?,?,?,?,?,?,?)", [
        ("M-15/07", "Milestone 15/07 — Quality, Organization and Validation", "Milestone", "2026-07-15", "upcoming", "R. Castellanos",
         "Quality/org/validation evidence complete", "Gate passes on assembled evidence", None, None),
        ("M-27/06", "Milestone 27/06 — Template fully validated; R2 scope defined", "Milestone", "2026-06-27", "upcoming", "R. Castellanos",
         "Template validated; high-level R2 scope and business process defined", "Gate passes on assembled evidence", None, None),
        ("M-22/08", "Milestone 22/08 — Localization build & FIT 1 done; R2 plan defined", "Milestone", "2026-08-22", "upcoming", "R. Castellanos",
         "Localization build and FIT 1 completed; checkpoint for FIT deliverables pre-Milestone 05", "Detailed project plan & resources defined for R2", None, None),
        ("M-30/10", "Milestone 30/10 — Template build finalized", "Milestone", "2026-10-30", "upcoming", "R. Castellanos",
         "Template build complete", "Gate passes on assembled evidence", None, None),
        ("M-MID", "Mid-cycle checkpoint — UAT / Release / Business Validation start", "Milestone", "2026-09-15", "upcoming", "R. Castellanos",
         "Checkpoint review", "UAT/release/business validation start confirmed", None, None),
        ("M-19/10", "Milestone 19/10 — UAT completed; handover to AMS; R2 design done", "Milestone", "2026-10-19", "upcoming", "R. Castellanos",
         "UAT completed (gateways check)", "Handover to AMS; Solution Design Release 2 complete", None, None),
        ("M-01/11", "MAJOR MILESTONE 01/11 — Release Go-Live", "Go-Live", "2026-11-01", "upcoming", "R. Castellanos",
         "All prior milestones passed; readiness evidence complete", "Go-live on assembled evidence", None, None),
        ("M-21/12", "Milestone 21/12 — Hypercare finished; R2 build complete", "Milestone", "2026-12-21", "upcoming", "R. Castellanos",
         "Warranty / hypercare phase finished", "Solution Build Release 2 complete", None, None),
    ])

    deliverables = [
        ("DEL-001", "Global Process Blueprint", "Standard process blueprint across all countries",
         "WS-CORE", "A. Reinhart", "E-020", "verified", "2026-01-28", "R. Castellanos", "2026-01-29",
         "SharePoint/BP/2026-014", "[]", "A", "areinhart", "PRJ-V1"),
        ("DEL-002", "Fit-Gap Analysis Register", "Consolidated gap register with dispositions",
         "WS-CORE", "A. Reinhart", "E-030", "in_review", "2026-04-08", None, None,
         "SharePoint/FG/register-v3", "[\"DEL-001\"]", "B", "areinhart", "PRJ-V1"),
        ("DEL-003", "Integration Landscape & Contracts", "End-to-end integration design with signed contracts",
         "WS-INT", "M. Okafor", "E-030", "in_progress", "2026-04-05", None, None,
         "", "[\"DEL-001\"]", "C", "mokafor", "PRJ-V1"),
        ("DEL-004", "Legacy Data Extraction Specs", "Extraction specs for all legacy systems",
         "WS-DATA", "S. Lindqvist", "E-030", "in_progress", "2026-04-03", None, None,
         "Jira/DATA-221", "[]", "B", "slindqvist", "PRJ-C1"),
        ("DEL-005", "Data Quality Rules & Profiling Report", "DQ rules signed off with profiling results",
         "WS-DATA", "S. Lindqvist", "E-030", "blocked", "2026-04-09", None, None,
         "", "[\"DEL-004\"]", "D", "slindqvist", "PRJ-C1"),
        ("DEL-006", "Target Operating Model", "TOM with roles, spans, country adaptations",
         "WS-CHANGE", "L. Moreau", "D-010", "not_started", "2026-06-10", None, None,
         "", "[\"DEL-002\"]", "", "lmoreau", "PRJ-V1"),
        ("DEL-007", "Training Curriculum & Materials", "Role-based curriculum for 4,000 users",
         "WS-CHANGE", "L. Moreau", "B-010", "not_started", "2026-08-28", None, None,
         "", "[\"DEL-006\"]", "", "lmoreau", "PRJ-C1"),
        ("DEL-008", "Cutover Runbook v1", "Full cutover runbook with timings and owners",
         "WS-CUT", "D. Petrov", "T-010", "not_started", "2026-11-15", None, None,
         "", "[\"DEL-003\",\"DEL-005\"]", "", "dpetrov", "PRJ-R1"),
        ("DEL-009", "Mock Cutover Rehearsal #2 Report", "Second rehearsal results with defect log",
         "WS-CUT", "D. Petrov", "C-005", "not_started", "2027-02-19", None, None,
         "", "[\"DEL-008\"]", "", "dpetrov", "PRJ-R1"),
        ("DEL-010", "Go-Live Readiness Assessment", "Independent readiness evidence pack for go/no-go",
         "WS-CUT", "D. Petrov", "C-005", "not_started", "2027-02-24", None, None,
         "", "[\"DEL-009\"]", "", "dpetrov", "PRJ-R1"),
    ]
    cur.executemany("INSERT INTO deliverables (id, title, description, workstream_id, owner, gate_id, state, due_date, verified_by, verified_date, evidence_ref, dependency_ids, grade, responsible_user, project_id, priority, tags, planned_hours, dtype) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [tuple(d) + ("medium", "", 0, "task") for d in deliverables])

    conditions = [
        ("COND-01", "E-020", "Close top-3 blueprint gaps with named process owners before E-030",
         "A. Reinhart", "2026-04-08", "open", "2026-01-30", "E-030"),
        ("COND-02", "E-020", "Appoint integration architect with contract authority",
         "M. Okafor", "2026-03-15", "met", "2026-01-30", "E-030"),
        ("COND-03", "E-020", "Publish data retention & archiving policy for legacy extracts",
         "S. Lindqvist", "2026-04-01", "open", "2026-01-30", "E-030"),
    ]
    cur.executemany("INSERT INTO conditions VALUES (?,?,?,?,?,?,?,?)", conditions)

    decisions = [
        ("DEC-01", "Approve custom workflow for PR approvals above threshold",
         "Finance process owner undecided between standard and custom workflow",
         "A. Reinhart", "2026-02-10", "2026-04-05", "open", "DEL-002 sign-off; config backlog sizing", None, None),
        ("DEC-02", "Select e-invoicing provider for 3 pilot countries",
         "Two vendors shortlisted; legal review complete",
         "M. Okafor", "2026-03-02", "2026-04-09", "open", "DEL-003 integration contracts", None, None),
        ("DEC-03", "Confirm archiving approach for 12-year-old legacy records",
         "Compliance requires either full migration or certified archive",
         "S. Lindqvist", "2026-03-20", "2026-04-01", "escalated", "DEL-005 (blocked deliverable)", None, None),
        ("DEC-04", "Approve blueprint scope for shared services center",
         "SSC scope approved by steering on 2026-01-28",
         "L. Moreau", "2026-01-15", "2026-01-28", "decided", "", "Approved as proposed", "2026-01-28"),
    ]
    cur.executemany("INSERT INTO decisions VALUES (?,?,?,?,?,?,?,?,?,?)", decisions)

    raid = [
        ("RAID-01", "risk", "Legacy data quality worse than profiled in 2 systems",
         "Profiling shows null rates 3x higher than assumed in payroll and asset registers",
         "very_high", "mitigating", "S. Lindqvist", "2026-03-18", "up"),
        ("RAID-02", "issue", "DEL-005 blocked: archiving decision pending (DEC-03)",
         "Data quality rules cannot be finalized until compliance decision lands",
         "high", "open", "S. Lindqvist", "2026-03-25", "new"),
        ("RAID-03", "risk", "Integration architect capacity gap in April",
         "Architect committed to another program 40% through April",
         "high", "mitigating", "M. Okafor", "2026-03-10", "down"),
        ("RAID-04", "dependency", "DEL-003 contracts gate DEL-008 cutover runbook",
         "Runbook cannot be finalized without signed integration contracts",
         "medium", "open", "D. Petrov", "2026-03-22", "unchanged"),
        ("RAID-05", "risk", "Training material translation lead time underestimated",
         "6 languages; vendor quotes 8 weeks vs 5 planned",
         "medium", "open", "L. Moreau", "2026-03-28", "up"),
        ("RAID-06", "issue", "E-020 condition COND-01 at risk of expiry",
         "2 of 3 blueprint gaps still without process owner sign-off",
         "high", "open", "A. Reinhart", "2026-03-30", "new"),
    ]
    cur.executemany("INSERT INTO raid VALUES (?,?,?,?,?,?,?,?,?)", raid)

    evidence = [
        ("EV-01", "DEL-001", "Signed blueprint PDF", "SharePoint", "SharePoint/BP/2026-014", "present", "2026-01-29"),
        ("EV-02", "DEL-002", "Gap register v3 with dispositions", "SharePoint", "SharePoint/FG/register-v3", "partial", "2026-04-01"),
        ("EV-03", "DEL-003", "Integration contracts", "Teams + SharePoint", "Teams/INT/contracts-draft", "partial", "2026-04-01"),
        ("EV-04", "DEL-004", "Extraction specs", "Jira", "Jira/DATA-221", "partial", "2026-04-01"),
        ("EV-05", "DEL-005", "DQ rules + profiling report", "SharePoint", "", "missing", "2026-04-01"),
    ]
    cur.executemany("INSERT INTO evidence VALUES (?,?,?,?,?,?,?)", evidence)

    cur.executemany("INSERT INTO app_modules VALUES (?,?,?)", [
        ("decisions", "Decisions", 1),
        ("risks", "Risks", 1),
        ("gantt", "Gantt Chart", 1),
        ("kanban", "Kanban", 1),
        ("timereport", "Time Reporting", 1),
        ("agents", "AI Agents", 1),
        ("invoicing", "Invoicing (preview)", 0),
        ("bookkeeping", "Bookkeeping integration (available)", 0),
        ("projaccounting", "Project accounting (available)", 0),
        ("consolidation", "Consolidation (available)", 0),
        ("allocation", "Resource allocation grid", 1),
    ])

    time_entries = [
        ("TE-01", "DEL-001", "A. Reinhart", 32.0, "2026-W05"),
        ("TE-02", "DEL-002", "A. Reinhart", 28.5, "2026-W14"),
        ("TE-03", "DEL-003", "M. Okafor", 41.0, "2026-W14"),
        ("TE-04", "DEL-004", "S. Lindqvist", 22.0, "2026-W13"),
        ("TE-05", "DEL-005", "S. Lindqvist", 12.5, "2026-W13"),
        ("TE-06", "DEL-006", "L. Moreau", 8.0, "2026-W12"),
    ]
    cur.executemany("INSERT INTO time_entries VALUES (?,?,?,?,?,?,?,?)", [(t[0], t[1], t[2], t[3], t[4], "PRJ-R1", "", "") for t in time_entries])


    cur.executemany("INSERT OR REPLACE INTO program_phases VALUES (?,?,?,?,?)", [
        ("PH-FORMULATE", "Program Formulation", "2025-10-01", "2026-01-31", 0),
        ("PH-ORGANIZE", "Organization", "2026-02-01", "2026-05-31", 1),
        ("PH-DEPLOY", "Deployment", "2026-06-01", "2026-12-31", 2),
        ("PH-APPRAISE", "Appraisal", "2027-01-01", "2027-03-31", 3),
        ("PH-DISSOLVE", "Dissolution", "2027-04-01", "2027-06-30", 4),
    ])

    cur.execute("INSERT OR REPLACE INTO programs (id, name, status) VALUES (?,?,?)", ("PRG-01", "Core Transformation Program", "active"))
    cur.executemany("INSERT INTO projects (id, name, program_phase_id, sap_phase, start_date, end_date, status, light, project_type, charter_scope, description, quality, cost, time_kpi, pm, trend, program_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
        ('PRJ-R1', 'Factory China', 'PH-FORMULATE', 'Explore', '2026-02-01', '2026-08-31', 'active', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-R2', 'Planning Gallin', 'PH-ORGANIZE', 'Realize', '2026-03-01', '2026-10-30', 'active', 'amber', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-R3', 'Market Western Europe', 'PH-DEPLOY', 'Deploy', '2026-07-01', '2026-12-31', 'planned', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-R4', 'Version 2 North America', 'PH-DEPLOY', 'Deploy', '2026-09-01', '2027-02-28', 'planned', 'amber', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C1', 'Data Migration', 'PH-ORGANIZE', 'Realize', '2026-02-15', '2026-06-30', 'active', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C2', 'Testing', 'PH-DEPLOY', 'Realize', '2026-06-01', '2026-11-30', 'planned', 'amber', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C3', 'Cut over', 'PH-DEPLOY', 'Deploy', '2026-11-01', '2027-01-31', 'planned', 'red', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C4', 'Hypercare', 'PH-APPRAISE', 'Deploy', '2027-02-01', '2027-03-31', 'planned', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C5', 'Authorization', 'PH-ORGANIZE', 'Explore', '2026-03-01', '2026-07-31', 'planned', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C6', 'Training', 'PH-DEPLOY', 'Realize', '2026-08-01', '2026-12-15', 'planned', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C7', 'Business Realizing', 'PH-DEPLOY', 'Realize', '2026-07-15', '2026-12-31', 'planned', 'amber', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-V1', 'Version 1', 'PH-FORMULATE', 'Explore', '2026-02-01', '2026-08-31', 'active', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-V2', 'Version 2', 'PH-DEPLOY', 'Realize', '2026-06-01', '2026-12-31', 'planned', 'amber', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-V3', 'Version 3', 'PH-APPRAISE', 'Deploy', '2027-01-01', '2027-04-30', 'planned', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01')
    ])

    cur.execute("INSERT INTO doc_repo VALUES (1, 'teams', '', 0)")
    cur.execute("INSERT OR IGNORE INTO program_settings VALUES (1, 'green', 'deliverables')")
    cur.execute("INSERT OR IGNORE INTO mistral_config VALUES (1, '', 'mistral-large-latest', 'https://api.mistral.ai/v1', 0)")

    cur.executemany("INSERT OR IGNORE INTO users VALUES (?,?,?,?,?,?)", [
        ("areinhart", "A. Reinhart", "a.reinhart@example.com", "+46 70 111 22 33", "PRJ-01", "SAP S/4, Finance, Process design"),
        ("mokafor", "M. Okafor", "m.okafor@example.com", "+44 7700 900 123", "PRJ-01", "Integration, APIs, EDI"),
        ("slindqvist", "S. Lindqvist", "s.lindqvist@example.com", "+46 70 444 55 66", "PRJ-02", "Data migration, SQL, Data quality"),
        ("lmoreau", "L. Moreau", "l.moreau@example.com", "+33 6 12 34 56 78", "PRJ-02", "OCM, Training, Localization"),
        ("dpetrov", "D. Petrov", "d.petrov@example.com", "+385 91 234 5678", "PRJ-03", "Cutover, Testing, PMO"),
        ("rcastellanos", "R. Castellanos", "r.castellanos@example.com", "+1 415 555 0132", "", "PMO, Governance, Steering"),
    ])

    cur.executemany("INSERT OR IGNORE INTO task_integrations VALUES (?,?,?,?)", [
        ("google_tasks", 0, "", "default"),
        ("ms_todo", 0, "", ""),
        ("todoist", 0, "", ""),
    ])

    cur.executemany("INSERT INTO ai_agents VALUES (?,?,?,?,?,?,?)", [
        ("Program Pulse", "Status & forecasting", "PMO", "SAP Cloud ALM, register, minutes", 90, 1, 0),
        ("Status Drafter", "Consolidated reporting", "PMO", "Register, RAID, gate outcomes", 90, 1, 1),
        ("Executive Briefing", "Decision packs for the Gate Chair", "Gate Chair office", "Briefing pack, evidence record", 92, 1, 2),
        ("Health Predictor", "Trajectory warnings", "PMO", "Time entries, RAID, gate history", 88, 1, 3),
        ("RAID Extractor", "Risks & issues from the record", "PMO", "Minutes, tickets, test results", 90, 1, 4),
        ("Decision Log Keeper", "Open decisions & latency", "PMO", "Decision logs, mail", 90, 1, 5),
        ("Evidence Auditor", "Completeness vs exit criteria", "QA", "Evidence store, register", 95, 1, 6),
        ("Document Finder", "Live version, cited", "PMO", "Teams / SharePoint doc repo", 90, 1, 7),
        ("Metadata Structurer", "Register agents can trust", "Data team", "Register, schema registry", 93, 1, 8),
        ("Template Guardian", "Deviation & reuse checks", "Methodology", "Playbooks, templates", 90, 1, 9),
        ("SAP Best Practices", "Fit-to-standard guidance & BP catalog lookup", "SAP lead", "SAP Best Practices explorer, BP content", 92, 1, 10),
        ("Localization Advisor", "Country/language requirements & translation readiness", "Change lead", "Localization playbooks, legal reqs", 90, 1, 11),
    ])

    cur.executemany("INSERT INTO milestones VALUES (?,?,?,?,?)", [
        ("MS-01", "15/07", "2026-07-15", "Quality, Organization and Validation", ""),
        ("MS-02", "30/10", "2026-10-30", "Template build finalized", ""),
        ("MS-03", "27/06", "2026-06-27", "Template fully validated", "High level scope & business process defined for R2"),
        ("MS-04", "22/08", "2026-08-22", "Localization build and FIT 1 completed", "Checkpoint for FIT deliverables pre-Milestone 05; detailed project plan & resources defined for R2"),
        ("MS-05", "Mid-cycle", "2026-09-15", "Checkpoint for UAT / Release / Business Validation start", ""),
        ("MS-06", "19/10", "2026-10-19", "UAT completed (gateways check)", "Handover to AMS; completion of Solution Design Release 2"),
        ("MS-07", "01/11", "2026-11-01", "MAJOR MILESTONE: Release Go-Live", ""),
        ("MS-08", "21/12", "2026-12-21", "Warranty / Hypercare phase finished", "Completion of Solution Build Release 2"),
    ])

    cur.executemany("INSERT INTO mrf_dimensions VALUES (?,?,?,?)", [
        ("D1", "Scope", 10, 0),
        ("D2", "Deliverables", 20, 1),
        ("D3", "Quality", 15, 2),
        ("D4", "Dependencies", 15, 3),
        ("D5", "Resources", 10, 4),
        ("D6", "Acceptance", 15, 5),
        ("D7", "Downstream", 10, 6),
        ("D8", "Risk & blockers", 5, 7),
    ])

    cur.executemany("INSERT INTO mrf_criteria VALUES (?,?,?,?,?,?,?,?)", [
        ("D1-01", "D1", "Change requests closed against baseline", "count", "0", '{"green":"==0","amber":"<=2","red":">2"}', "PMO change log", "PMO"),
        ("D2-01", "D2", "Deliverables in evidence contract verified", "percent", "100", '{"green":">=100","amber":">=90","red":"<90"}', "Deliverables register", "PMO"),
        ("D3-01", "D3", "Open high-severity defects on milestone scope", "count", "0", '{"green":"==0","amber":"<=3","red":">3"}', "DefectDB report", "QA"),
        ("D4-01", "D4", "Inbound dependencies landed on or before target", "percent", "100", '{"green":">=100","amber":">=90","red":"<90"}', "Dependency tracker", "PMO"),
        ("D5-01", "D5", "Named resources confirmed for the cycle", "percent", "100", '{"green":">=100","amber":">=80","red":"<80"}', "Resource plan", "PMO"),
        ("D6-01", "D6", "Receiving party formally accepted (confirmation on record)", "boolean", "true", '{"green":"true","red":"false"}', "Decision log / confirmation mail", "Gate Chair"),
        ("D7-01", "D7", "Next milestone can start on planned date", "boolean", "true", '{"green":"true","red":"false"}', "Integrated plan", "PMO"),
        ("D8-01", "D8", "Open high/critical blockers on this milestone", "count", "0", '{"green":"==0","amber":"<=2","red":">2"}', "RAID register", "PMO"),
    ])

    cur.executemany("INSERT INTO mrf_evidence VALUES (?,?,?,?,?,?)", [
        ("E-030", "D1-01", "1", "2026-10-28", "PMO change log 2026-10-28", ""),
        ("E-030", "D2-01", "25", "2026-10-29", "register export", ""),
        ("E-030", "D3-01", "2", "2026-10-30", "DefectDB MS-open-high", ""),
        ("E-030", "D4-01", "80", "2026-10-29", "Dependency tracker", ""),
        ("E-030", "D5-01", "90", "2026-10-27", "Resource plan W44", ""),
        ("E-030", "D6-01", "false", "2026-10-30", "", ""),
        ("E-030", "D7-01", "true", "2026-10-28", "Integrated plan v12", ""),
        ("E-030", "D8-01", "1", "2026-10-30", "RAID register", ""),
        ("C-005", "D1-01", "0", "2026-10-30", "PMO change log", ""),
        ("C-005", "D2-01", "0", "2026-10-30", "register export", ""),
        ("C-005", "D3-01", "0", "2026-10-30", "DefectDB", ""),
        ("C-005", "D4-01", "0", "2026-10-30", "Dependency tracker", ""),
        ("C-005", "D5-01", "0", "2026-10-30", "Resource plan", ""),
        ("C-005", "D6-01", "false", "2026-10-30", "", ""),
        ("C-005", "D7-01", "false", "2026-10-30", "Integrated plan", ""),
        ("C-005", "D8-01", "0", "2026-10-30", "RAID register", ""),
    ])

    cur.executemany("INSERT INTO wbs VALUES (?,?,?,?,?,?,?)", [
        ("WBS-R1", "PRJ-R1", "", "1", "Factory China", "2026-02-01", "2026-08-31"),
        ("WBS-R1-1", "PRJ-R1", "WBS-R1", "1.1", "Design & blueprint", "2026-02-01", "2026-05-31"),
        ("WBS-R1-2", "PRJ-R1", "WBS-R1", "1.2", "Build & configure", "2026-06-01", "2026-08-15"),
        ("WBS-C1", "PRJ-C1", "", "1", "Data Migration", "2026-02-15", "2026-06-30"),
        ("WBS-C2", "PRJ-C2", "", "1", "Testing", "2026-06-01", "2026-11-30"),
        ("WBS-C3", "PRJ-C3", "", "1", "Cut over", "2026-11-01", "2027-01-31"),
    ])
    db.commit()


def seed_columns(db: sqlite3.Connection):
    cur = db.cursor()
    cur.execute("SELECT COUNT(*) FROM kanban_columns")
    if cur.fetchone()[0] > 0:
        return
    defaults = [
        ("not_started", "Not started", 0, 1),
        ("in_progress", "In progress", 1, 1),
        ("in_review", "In review", 2, 1),
        ("blocked", "Blocked", 3, 1),
        ("verified", "Verified", 4, 1),
    ]
    cur.executemany("INSERT INTO kanban_columns VALUES (?,?,?,?)", defaults)
    db.commit()
