export type RagStatus = 'on_track' | 'at_risk' | 'off_track' | 'completed';

export type Priority = 'critical' | 'high' | 'medium' | 'low';

export type Stage = 'planning' | 'in_execution' | 'gate_review' | 'completed';

export type ViewType =
  | 'home' | 'program' | 'projects' | 'work' | 'gates' | 'ledger' | 'raid'
  | 'time' | 'resources' | 'status_reports' | 'project_dashboard' | 'roadmap' | 'app_store' | 'expenses' | 'readiness' | 'settings'
  | 'list' | 'timeline' | 'board' | 'dashboard' | 'risks';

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

export type RiskStatus = 'open' | 'mitigating' | 'accepted' | 'closed';

export interface Risk {
  id: string;
  title: string;
  description: string;
  initiativeId: string | null;
  severity: Priority;
  status: RiskStatus;
  owner: string;
  mitigation: string;
  identifiedDate: string;
  reviewDate: string;
}

export interface TimeEntry {
  id: string;
  initiativeId: string;
  milestoneId: string | null;
  user: string;
  date: string;
  hours: number;
  note: string;
}

export interface Filters {
  search: string;
  portfolio: string;
  workstream: string;
  priority: string;
  owner: string;
  kpi: RagStatus | 'all';
}

export interface Me { username: string; name: string; role: string; user_type?: string; permissions?: Record<string, boolean>; }
export interface HubState {
  me: Me | null;
  activeProjectId: string | null;
  previousView: ViewType;
  initiatives: Initiative[];
  risks: Risk[];
  timeEntries: TimeEntry[];
  selectedId: string | null;
  view: ViewType;
  savedView: SavedView;
  filters: Filters;
  sort: SortKey;
  sidebarCollapsed: boolean;
  modalOpen: boolean;
  riskModalOpen: boolean;
}
