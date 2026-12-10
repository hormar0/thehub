import React, { createContext, useContext, useEffect, useMemo, useReducer } from 'react';
import type {
  Filters,
  HubState,
  Initiative,
  Milestone,
  Priority,
  RagStatus,
  Risk,
  RiskStatus,
  SavedView,
  SortKey,
  Stage,
  StatusUpdate,
  TimeEntry,
  ViewType,
} from '../types';
import { buildSeed, buildSeedRisks, buildSeedTimeEntries } from '../data/seed';
import { CURRENT_USER, initiativeProgress, nextMilestone, PRIORITY_ORDER, RAG_ORDER } from '../utils';
import { logError } from '../lib/errorLog';
import { api } from '../lib/api';

// Hydrate initiatives from the Python backend (PR #1 API). Falls back to seed data when offline.
async function hydrateFromBackend(): Promise<Partial<PersistedState> | null> {
  try {
    const [progs, dels, org] = await Promise.all([
      api<{ projects: any[] }>('/program'),
      api<any[]>('/deliverables'),
      api<any[]>('/org'),
    ]);
    const rag = (light: string): RagStatus => light === 'green' ? 'on_track' : light === 'amber' ? 'at_risk' : light === 'red' ? 'off_track' : 'completed';
    const stage = (p: any): Stage => p.status === 'closed' ? 'completed' : p.program_phase_id === 'PH-FORMULATE' ? 'planning' : p.program_phase_id === 'PH-ORGANIZE' ? 'in_execution' : p.program_phase_id === 'PH-DEPLOY' ? 'gate_review' : 'completed';
    const initiatives: Initiative[] = progs.projects.map((p: any) => ({
      id: p.id, code: p.id, name: p.name, description: p.description || p.charter_scope || '',
      portfolio: 'All Portfolios', workstream: p.project_type || 'core',
      owner: p.pm || org.find(o => o.project_id === p.id && o.role === 'pm')?.username || '—',
      sponsor: '', priority: 'medium', status: rag(p.light), stage: stage(p),
      startDate: p.start_date, targetDate: p.end_date, budgetStatus: p.cost || 'green',
      milestones: dels.filter((d: any) => d.project_id === p.id).map((d: any) => ({
        id: d.id, title: d.title, dueDate: d.due_date || '', completed: d.state === 'verified',
        isGate: !!d.gate_id, owner: d.owner || '',
      })),
      updates: [],
    }));
    return { initiatives };
  } catch {
    return null;
  }
}

const STORAGE_KEY = 'the-hub-state-v2';
const LEGACY_KEY = 'the-hub-state-v1';
const STORAGE_VERSION = 2;

const defaultFilters: Filters = {
  search: '',
  portfolio: 'all',
  workstream: 'all',
  priority: 'all',
  owner: 'all',
  kpi: 'all',
};

interface PersistedState {
  version: number;
  initiatives: Initiative[];
  risks: Risk[];
  timeEntries: TimeEntry[];
}

function freshState(): Omit<PersistedState, 'version'> {
  return { initiatives: buildSeed(), risks: buildSeedRisks(), timeEntries: buildSeedTimeEntries() };
}

function migrate(raw: unknown, source: string): PersistedState | null {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return null;
    return { version: STORAGE_VERSION, initiatives: raw as Initiative[], ...freshStateOnlyRisksTime() };
  }
  if (raw && typeof raw === 'object') {
    const p = raw as Partial<PersistedState> & { version?: number };
    if (!Array.isArray(p.initiatives) || p.initiatives.length === 0) return null;
    const v = typeof p.version === 'number' ? p.version : 1;
    if (v > STORAGE_VERSION) {
      logError('storage', `Stored state version ${v} is newer than supported ${STORAGE_VERSION} (from ${source}); falling back to seed data.`);
      return null;
    }
    return {
      version: STORAGE_VERSION,
      initiatives: p.initiatives,
      risks: Array.isArray(p.risks) ? p.risks : buildSeedRisks(),
      timeEntries: Array.isArray(p.timeEntries) ? p.timeEntries : buildSeedTimeEntries(),
    };
  }
  return null;
}

function freshStateOnlyRisksTime(): Pick<PersistedState, 'risks' | 'timeEntries'> {
  return { risks: buildSeedRisks(), timeEntries: buildSeedTimeEntries() };
}

function loadPersisted(): PersistedState {
  const fallback: PersistedState = { version: STORAGE_VERSION, ...freshState() };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const migrated = migrate(JSON.parse(raw), STORAGE_KEY);
      if (migrated) return migrated;
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const migrated = migrate(JSON.parse(legacy), LEGACY_KEY);
      if (migrated) return migrated;
    }
  } catch (err) {
    logError('storage', `Failed to read persisted state: ${err instanceof Error ? err.message : String(err)}`, err instanceof Error ? err.stack : undefined);
  }
  return fallback;
}

const persisted = loadPersisted();

const initialState: HubState = {
  initiatives: persisted.initiatives,
  risks: persisted.risks,
  timeEntries: persisted.timeEntries,
  selectedId: null,
  view: 'list',
  savedView: 'all',
  filters: defaultFilters,
  sort: 'health',
  sidebarCollapsed: true,  // minimized by default: icons only
  modalOpen: false,
  riskModalOpen: false,
};

type Action =
  | { type: 'hydrate'; initiatives: Initiative[] }
  | { type: 'setView'; view: ViewType }
  | { type: 'setSavedView'; value: SavedView }
  | { type: 'setFilter'; key: keyof Filters; value: string }
  | { type: 'toggleKpi'; status: RagStatus | 'all' }
  | { type: 'setSort'; sort: SortKey }
  | { type: 'select'; id: string | null }
  | { type: 'setStatus'; id: string; status: RagStatus }
  | { type: 'setStage'; id: string; stage: Stage }
  | { type: 'setTitle'; id: string; title: string }
  | { type: 'toggleMilestone'; initId: string; milestoneId: string }
  | { type: 'addMilestone'; initId: string; milestone: Omit<Milestone, 'id'> }
  | { type: 'deleteMilestone'; initId: string; milestoneId: string }
  | { type: 'addInitiative'; initiative: Initiative }
  | { type: 'postUpdate'; initId: string; update: StatusUpdate }
  | { type: 'toggleSidebar' }
  | { type: 'openModal' }
  | { type: 'closeModal' }
  | { type: 'openRiskModal' }
  | { type: 'closeRiskModal' }
  | { type: 'addRisk'; risk: Risk }
  | { type: 'setRiskStatus'; id: string; status: RiskStatus }
  | { type: 'deleteRisk'; id: string }
  | { type: 'addTimeEntry'; entry: TimeEntry }
  | { type: 'deleteTimeEntry'; id: string };

function updateInitiative(
  state: HubState,
  id: string,
  fn: (i: Initiative) => Initiative,
): HubState {
  return {
    ...state,
    initiatives: state.initiatives.map((i) => (i.id === id ? fn(i) : i)),
  };
}

function reducer(state: HubState, action: Action): HubState {
  switch (action.type) {
    case 'hydrate':
      return { ...state, initiatives: action.initiatives };
    case 'setView':
      return { ...state, view: action.view };
    case 'setSavedView':
      return { ...state, savedView: action.value };
    case 'setFilter':
      return { ...state, filters: { ...state.filters, [action.key]: action.value } };
    case 'toggleKpi':
      return {
        ...state,
        filters: {
          ...state.filters,
          kpi: state.filters.kpi === action.status ? 'all' : action.status,
        },
      };
    case 'setSort':
      return { ...state, sort: action.sort };
    case 'select':
      return { ...state, selectedId: action.id };
    case 'setStatus':
      return updateInitiative(state, action.id, (i) => ({ ...i, status: action.status }));
    case 'setStage':
      return updateInitiative(state, action.id, (i) => ({ ...i, stage: action.stage }));
    case 'setTitle':
      return updateInitiative(state, action.id, (i) => ({ ...i, name: action.title }));
    case 'toggleMilestone':
      return updateInitiative(state, action.initId, (i) => ({
        ...i,
        milestones: i.milestones.map((m) =>
          m.id === action.milestoneId ? { ...m, completed: !m.completed } : m,
        ),
      }));
    case 'addMilestone':
      return updateInitiative(state, action.initId, (i) => ({
        ...i,
        milestones: [
          ...i.milestones,
          { ...action.milestone, id: `m-${Math.random().toString(36).slice(2, 9)}` },
        ],
      }));
    case 'deleteMilestone':
      return updateInitiative(state, action.initId, (i) => ({
        ...i,
        milestones: i.milestones.filter((m) => m.id !== action.milestoneId),
      }));
    case 'addInitiative':
      return { ...state, initiatives: [...state.initiatives, action.initiative] };
    case 'postUpdate':
      return updateInitiative(state, action.initId, (i) => ({
        ...i,
        updates: [action.update, ...i.updates],
      }));
    case 'toggleSidebar':
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case 'openModal':
      return { ...state, modalOpen: true };
    case 'closeModal':
      return { ...state, modalOpen: false };
    case 'openRiskModal':
      return { ...state, riskModalOpen: true };
    case 'closeRiskModal':
      return { ...state, riskModalOpen: false };
    case 'addRisk':
      return { ...state, risks: [...state.risks, action.risk] };
    case 'setRiskStatus':
      return {
        ...state,
        risks: state.risks.map((r) => (r.id === action.id ? { ...r, status: action.status } : r)),
      };
    case 'deleteRisk':
      return { ...state, risks: state.risks.filter((r) => r.id !== action.id) };
    case 'addTimeEntry':
      return { ...state, timeEntries: [action.entry, ...state.timeEntries] };
    case 'deleteTimeEntry':
      return { ...state, timeEntries: state.timeEntries.filter((t) => t.id !== action.id) };
    default:
      return state;
  }
}

interface HubContextValue {
  state: HubState;
  dispatch: React.Dispatch<Action>;
  initiativeById: (id: string | null) => Initiative | null;
  filtered: Initiative[];
  selected: Initiative | null;
  lobbyCounts: {
    total: number;
    overallPct: number;
    byStatus: Record<RagStatus, number>;
    slipping14: number;
    overdueGates: number;
  };
  workstreams: string[];
  owners: string[];
  portfolios: string[];
}

const HubContext = createContext<HubContextValue | null>(null);

function isThisMonth(iso: string): boolean {
  const now = new Date();
  const d = new Date(iso + 'T00:00:00');
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

export function applyFilters(
  initiatives: Initiative[],
  savedView: SavedView,
  filters: Filters,
): Initiative[] {
  let list = initiatives;
  if (savedView === 'attention') {
    list = list.filter((i) => i.status === 'at_risk' || i.status === 'off_track');
  } else if (savedView === 'thisMonth') {
    list = list.filter((i) => {
      const n = nextMilestone(i);
      return n !== null && isThisMonth(n.dueDate);
    });
  } else if (savedView === 'mine') {
    list = list.filter((i) => i.owner === CURRENT_USER);
  }
  if (filters.kpi !== 'all') list = list.filter((i) => i.status === filters.kpi);
  if (filters.portfolio !== 'all') list = list.filter((i) => i.portfolio === filters.portfolio);
  if (filters.workstream !== 'all') list = list.filter((i) => i.workstream === filters.workstream);
  if (filters.priority !== 'all') list = list.filter((i) => i.priority === filters.priority);
  if (filters.owner !== 'all') list = list.filter((i) => i.owner === filters.owner);
  const q = filters.search.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        i.owner.toLowerCase().includes(q) ||
        i.workstream.toLowerCase().includes(q) ||
        i.milestones.some((m) => m.title.toLowerCase().includes(q)),
    );
  }
  return list;
}

export function sortInitiatives(list: Initiative[], sort: SortKey): Initiative[] {
  const sorted = [...list];
  if (sort === 'health') {
    sorted.sort(
      (a, b) =>
        RAG_ORDER.indexOf(a.status) - RAG_ORDER.indexOf(b.status) ||
        initiativeProgress(a) - initiativeProgress(b),
    );
  } else if (sort === 'nextMilestone') {
    sorted.sort((a, b) => {
      const na = nextMilestone(a);
      const nb = nextMilestone(b);
      if (!na && !nb) return 0;
      if (!na) return 1;
      if (!nb) return -1;
      return na.dueDate.localeCompare(nb.dueDate);
    });
  } else if (sort === 'progress') {
    sorted.sort((a, b) => initiativeProgress(a) - initiativeProgress(b));
  } else if (sort === 'priority') {
    sorted.sort(
      (a, b) => PRIORITY_ORDER.indexOf(a.priority as Priority) - PRIORITY_ORDER.indexOf(b.priority as Priority),
    );
  }
  return sorted;
}

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  useEffect(() => {
    hydrateFromBackend().then(hyd => {
      if (hyd?.initiatives?.length) dispatch({ type: 'hydrate', initiatives: hyd.initiatives });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    try {
      const persisted: PersistedState = {
        version: STORAGE_VERSION,
        initiatives: state.initiatives,
        risks: state.risks,
        timeEntries: state.timeEntries,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch (err) {
      logError('storage', `Failed to persist state: ${err instanceof Error ? err.message : String(err)}`, err instanceof Error ? err.stack : undefined);
    }
  }, [state.initiatives, state.risks, state.timeEntries]);

  const value = useMemo<HubContextValue>(() => {
    const lobbyBase = applyFilters(state.initiatives, state.savedView, {
      ...state.filters,
      kpi: 'all',
    });
    const byStatus = { on_track: 0, at_risk: 0, off_track: 0, completed: 0 } as Record<RagStatus, number>;
    let slipping14 = 0;
    let overdueGates = 0;
    let totalMilestones = 0;
    let doneMilestones = 0;
    for (const i of lobbyBase) {
      byStatus[i.status] += 1;
      for (const m of i.milestones) {
        totalMilestones += 1;
        if (m.completed) {
          doneMilestones += 1;
        } else {
          const d = new Date(m.dueDate + 'T00:00:00');
          const now = new Date();
          const diff = Math.round((d.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
          if (diff >= 0 && diff <= 14) slipping14 += 1;
          if (m.isGate && diff < 0) overdueGates += 1;
        }
      }
    }
    const filtered = sortInitiatives(
      applyFilters(state.initiatives, state.savedView, state.filters),
      state.sort,
    );
    return {
      state,
      dispatch,
      initiativeById: (id) => state.initiatives.find((i) => i.id === id) ?? null,
      filtered,
      selected: state.initiatives.find((i) => i.id === state.selectedId) ?? null,
      lobbyCounts: {
        total: lobbyBase.length,
        overallPct: totalMilestones === 0 ? 0 : Math.round((doneMilestones / totalMilestones) * 100),
        byStatus,
        slipping14,
        overdueGates,
      },
      workstreams: Array.from(new Set(state.initiatives.map((i) => i.workstream))).sort(),
      owners: Array.from(new Set(state.initiatives.map((i) => i.owner))).sort(),
      portfolios: Array.from(new Set(state.initiatives.map((i) => i.portfolio))).sort(),
    };
  }, [state]);

  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used within HubProvider');
  return ctx;
}
