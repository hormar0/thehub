export type ViewType =
  | 'home'
  | 'program'
  | 'projects'
  | 'work'
  | 'gates'
  | 'ledger'
  | 'raid'
  | 'time'
  | 'resources'
  | 'status_reports'
  | 'project_dashboard'
  | 'roadmap'
  | 'app_store'
  | 'expenses'
  | 'files'
  | 'readiness'
  | 'settings';

export interface Me {
  username: string;
  name: string;
  role: string;
  user_type?: string;
  permissions?: Record<string, boolean>;
}

export interface HubState {
  me: Me | null;
  activeProjectId: string | null;
  previousView: ViewType;
  view: ViewType;
  sidebarCollapsed: boolean;
}
