import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { HubProvider, useHub } from './store/HubContext';
import ErrorBoundary from './components/ErrorBoundary';
import { installGlobalErrorHandlers } from './lib/errorLog';
import './index.css';

installGlobalErrorHandlers();

function Root() {
  return (
    <HubProvider>
      <ErrorBoundaryWithLog>
        <App />
      </ErrorBoundaryWithLog>
    </HubProvider>
  );
}

function ErrorBoundaryWithLog({ children }: { children: React.ReactNode }) {
  const { dispatch } = useHub();
  return <ErrorBoundary onOpenErrorLog={() => dispatch({ type: 'openErrorLog' })}>{children}</ErrorBoundary>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
