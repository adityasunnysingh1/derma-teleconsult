import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/query';
import { loadStoredRefreshToken } from './lib/api';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App';
import './styles.css';
import './styles-inbox.css';
import './styles-booking.css';
import './styles-chat.css';
import './styles-chatlink.css';
import './styles-care.css';
import './styles-doctor.css';
import './styles-polish.css';
import './styles-mindtribe.css';
import './styles-app-premium.css';
import './styles-premium-finish.css';
import './styles-auth.css';
import './styles-care-premium.css';
import './styles-discovery-booking-chat.css';
import './styles-forms-premium.css';
import './styles-doctor-premium.css';
import './styles-admin-inbox-premium.css';
import './styles-landing-premium.css';
import './styles-final-premium.css';
import './styles-mobile-polish.css';

loadStoredRefreshToken();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element missing');

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
