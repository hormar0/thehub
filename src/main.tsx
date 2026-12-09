import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { HubProvider } from './store/HubContext';
import ErrorBoundary from './components/ErrorBoundary';
import { installGlobalErrorHandlers } from './lib/errorLog';
import './index.css';

installGlobalErrorHandlers();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HubProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </HubProvider>
  </React.StrictMode>,
);
