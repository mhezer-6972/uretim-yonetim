import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

const originalFetch = window.fetch.bind(window);
if (!sessionStorage.getItem('production:database-environment')) {
  sessionStorage.setItem('production:database-environment', import.meta.env.DEV ? 'test' : 'live');
}
window.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return originalFetch(input, options);
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(options?.headers).forEach((value, key) => headers.set(key, value));
  headers.set('X-Database-Environment', sessionStorage.getItem('production:database-environment') === 'live' ? 'live' : 'test');
  const route = url.pathname.replace(/^\/+|\/+$/g, '');
  const branchId = sessionStorage.getItem('production:branch-context');
  if (branchId && route !== 'api/branches' && route !== 'api/organization/context') headers.set('X-Production-Branch-Id', branchId);
  return originalFetch(input, { ...options, headers });
};

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
