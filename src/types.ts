export type RagStatus = 'on_track' | 'at_risk' | 'off_track' | 'completed';

export type Priority = 'critical' | 'high' | 'medium' | 'low';

export type Stage = 'planning' | 'in_execution' | 'gate_review' | 'completed';

export type ViewType = 'list' | 'timeline' | 'board' | 'dashboard';

export type SavedView = 'all' | 'attention' | 'thisMonth' | 'mine';

export type MilestoneStatus = 'done' | 'overdue' | 'at_risk' | 'upcoming';

export type SortKey = 'health' | 'nextMilestone' | 'progress' | 'priority';

export interface Milestone {
  id: string;
  title: string;
  dueDate: string;
  completed: boolean;
  isGate: boolean;
  owner: string;
}

export interface StatusUpdate {
  id: string;
  author: string;
  timestamp: string;
  status: RagStatus;
  note: string;
}

export interface Initiative {
  id: string;
  code: string;
  name: string;
  description: string;
  portfolio: string;
  workstream: string;
  owner: string;
  sponsor: string;
  priority: Priority;
  status: RagStatus;
  stage: Stage;
  startDate: string;
  targetDate: string;
  budgetStatus: string;
  milestones: Milestone[];
  updates: StatusUpdate[];
}

export interface Filters {
  search: string;
  portfolio: string;
  workstream: string;
  priority: string;
  owner: string;
  kpi: RagStatus | 'all';
}

export interface HubState {
  initiatives: Initiative[];
  selectedId: string | null;
  view: ViewType;
  savedView: SavedView;
  filters: Filters;
  sort: SortKey;
  sidebarCollapsed: boolean;
  modalOpen: boolean;
}
