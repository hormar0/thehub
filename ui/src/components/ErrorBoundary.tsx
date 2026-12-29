import React from 'react';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { logError } from '../lib/errorLog';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logError('errorboundary', error.message, error.stack, info.componentStack ?? undefined);
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div role="alert" className="flex h-full flex-col items-center justify-center overflow-y-auto bg-transparent p-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-800"><CircleAlert size={28} /></div>
          <h1 className="mt-4 text-lg font-bold text-navy">Something went wrong</h1>
          <p className="mt-1 max-w-md break-words text-sm text-slate-500">{this.state.error.message || 'An unexpected error occurred.'} The error was saved to the local browser log and sent to the server when available.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-navy px-4 py-2 text-[13px] font-semibold text-white hover:bg-navy-deep"><RotateCcw size={14} />Reload app</button>
        </div>
      );
    }
    return this.props.children;
  }
}
