import React from 'react';
import { CircleAlert, RotateCcw, Bug } from 'lucide-react';
import { logError } from '../lib/errorLog';

interface Props {
  children: React.ReactNode;
  onOpenErrorLog?: () => void;
}

interface State {
  error: Error | null;
  info: React.ErrorInfo | null;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, info: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logError('errorboundary', error.message, error.stack, info.componentStack ?? undefined);
    this.setState({ info });
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center bg-canvas p-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FEE2E2] text-[#991B1B]">
            <CircleAlert size={28} />
          </div>
          <h1 className="mt-4 text-lg font-bold text-navy">Something went wrong</h1>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            {this.state.error.message || 'An unexpected error occurred.'} The error has been captured in the error log.
          </p>
          <div className="mt-5 flex gap-2">
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-4 py-2 text-[13px] font-semibold text-white hover:bg-navy-deep"
            >
              <RotateCcw size={14} /> Reload app
            </button>
            {this.props.onOpenErrorLog && (
              <button
                onClick={this.props.onOpenErrorLog}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-4 py-2 text-[13px] font-semibold text-navy hover:bg-slate-50"
              >
                <Bug size={14} /> Open error log
              </button>
            )}
          </div>
          {this.state.error.stack && (
            <pre className="mt-6 max-h-48 w-full max-w-2xl overflow-auto rounded-lg border border-line bg-white p-3 text-left text-[10px] leading-relaxed text-slate-500">
              {this.state.error.stack}
            </pre>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}
