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

export interface WorkspacePlan {
  name: string;
  status: 'trial' | 'active' | 'past_due' | 'enterprise';
  billing_cycle: string;
  seat_limit: number;
  seats_used: number;
  renewal_date: string;
  notes: string;
  modules_installed: number;
  agents_installed: number;
}

export interface Me {
  username: string;
  name: string;
  first_name?: string;
  last_name?: string;
  employer_company?: string;
  employer_entity_id?: string;
  role: string;
  user_type?: string;
  user_type_label?: string;
  email?: string;
  labels?: string;
  permissions?: Record<string, boolean>;
  plan?: WorkspacePlan;
  version?: string;
}

export interface HubState {
  me: Me | null;
  activeProjectId: string | null;
  previousView: ViewType;
  view: ViewType;
  sidebarCollapsed: boolean;
}
