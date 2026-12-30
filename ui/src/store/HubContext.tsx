import React, { createContext, useContext, useEffect, useMemo, useReducer } from 'react';
import { api, getToken } from '../lib/api';
import type { HubState, Me, ViewType } from '../types';

type Action =
  | { type: 'setView'; view: ViewType }
  | { type: 'toggleSidebar' }
  | { type: 'setMe'; me: Me | null }
  | { type: 'openProject'; projectId: string }
  | { type: 'backFromProject' };

const initialState: HubState = {
  me: null,
  activeProjectId: null,
  previousView: 'home',
  view: 'home',
  sidebarCollapsed: typeof window !== 'undefined' && window.innerWidth < 1024,
};

function reducer(state: HubState, action: Action): HubState {
  switch (action.type) {
    case 'setView':
      return { ...state, view: action.view, activeProjectId: action.view === 'project_dashboard' ? state.activeProjectId : null };
    case 'toggleSidebar':
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case 'setMe':
      return { ...state, me: action.me };
    case 'openProject':
      return { ...state, previousView: state.view, activeProjectId: action.projectId, view: 'project_dashboard' };
    case 'backFromProject':
      return { ...state, view: state.previousView || 'home', activeProjectId: null };
    default:
      return state;
  }
}

interface HubContextValue {
  state: HubState;
  dispatch: React.Dispatch<Action>;
}

const HubContext = createContext<HubContextValue | null>(null);

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      const token = getToken();
      if (!token) return;
      api<Me>('/me').then(me => { if (active && getToken() === token) dispatch({ type: 'setMe', me }); }).catch(() => {});
    };
    const clear = () => { if (active) dispatch({ type: 'setMe', me: null }); };
    window.addEventListener('hub:me-changed', refresh);
    window.addEventListener('hub:logout', clear);
    return () => {
      active = false;
      window.removeEventListener('hub:me-changed', refresh);
      window.removeEventListener('hub:logout', clear);
    };
  }, [dispatch]);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub(): HubContextValue {
  const context = useContext(HubContext);
  if (!context) throw new Error('useHub must be used within HubProvider');
  return context;
}
