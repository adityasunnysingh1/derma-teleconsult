import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth, ProtectedRoute } from './lib/auth';
import { useToast } from './components/Toast';
import { hasAdminSession } from './lib/admin-api';
import { UnreadBadge } from './components/UnreadBadge';
import { AdminRoute } from './components/AdminRoute';
import { Button, EmptyState, Spinner } from './components/ui';
import MindtribeLanding from './pages/MindtribeLanding';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const HealthPage = lazy(() => import('./pages/HealthPage'));
const DiscoveryPage = lazy(() => import('./pages/DiscoveryPage'));
const InboxPage = lazy(() => import('./pages/InboxPage'));
const BookingPage = lazy(() => import('./pages/BookingPage'));
const ChatPage = lazy(() => import('./pages/ChatPage'));
const MyCarePage = lazy(() => import('./pages/MyCarePage'));
const IntakePage = lazy(() => import('./pages/IntakePage'));
const PrescriptionPage = lazy(() => import('./pages/PrescriptionPage'));
const ReviewPage = lazy(() => import('./pages/ReviewPage'));
const CasePanel = lazy(() => import('./pages/CasePanel'));
const DoctorQueuePage = lazy(() => import('./pages/DoctorQueuePage'));
const FollowUpsPage = lazy(() => import('./pages/FollowUpsPage'));
const DoctorFollowUpsPage = lazy(() => import('./pages/DoctorFollowUpsPage'));
const PracticeSettingsPage = lazy(() => import('./pages/PracticeSettingsPage'));
const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage'));
const AdminDoctorsPage = lazy(() => import('./pages/AdminDoctorsPage'));
const AdminAnalyticsPage = lazy(() => import('./pages/AdminAnalyticsPage'));
const AdminReportsPage = lazy(() => import('./pages/AdminReportsPage'));
const AdminTeamPage = lazy(() => import('./pages/AdminTeamPage'));
const AdminInviteRedeemPage = lazy(() => import('./pages/AdminInviteRedeemPage'));

function Header() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const initial = (user?.name ?? user?.phone ?? '?').trim().charAt(0).toUpperCase();
  const isPatient = user?.role === 'PATIENT';
  const isDoctor = user?.role === 'DOCTOR';

  return (
    <header className="topbar">
      <NavLink to="/" className="brand">&#x2726; Derma</NavLink>
      <nav>
        <NavLink to="/" end>Doctors</NavLink>
        {isPatient && <NavLink to="/me">My Care</NavLink>}
        {isPatient && <NavLink to="/follow-ups">Follow-ups</NavLink>}
        {isDoctor && <NavLink to="/inbox">Cases</NavLink>}
        {isDoctor && <NavLink to="/doctor/follow-ups">Follow-ups</NavLink>}
        {isDoctor && <NavLink to="/doctor/queue">Queue</NavLink>}
        {isDoctor && <NavLink to="/doctor/settings">Settings</NavLink>}
        <NavLink to="/inbox">Inbox <UnreadBadge /></NavLink>
        <NavLink to="/health">Status</NavLink>
        {hasAdminSession() && <NavLink to="/admin/doctors">Admin</NavLink>}
        {hasAdminSession() && <NavLink to="/admin/analytics">Analytics</NavLink>}
{hasAdminSession() && <NavLink to="/admin/reports">Reports</NavLink>}
        {hasAdminSession() && <NavLink to="/admin/team">Team</NavLink>}
      </nav>
      <div className="header-right">
        {user ? (
          <>
            <span className="avatar" title={user.phone}>{initial}</span>
            <Button
              variant="ghost"
              onClick={async () => {
                await logout();
                toast.push('info', 'Signed out.');
                navigate('/login');
              }}
            >
              Sign out
            </Button>
          </>
        ) : (
          <NavLink to="/login" className="btn btn-primary btn-link">Login</NavLink>
        )}
      </div>
    </header>
  );
}

export default function App() {
  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header />
      <main id="main-content">
        <Suspense fallback={<div className="center"><Spinner /></div>}>
          <Routes>
            <Route path="/" element={<MindtribeLanding />} />
            <Route path="/discovery" element={<DiscoveryPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/health" element={<HealthPage />} />
            <Route path="/inbox" element={<ProtectedRoute><InboxPage /></ProtectedRoute>} />
            <Route path="/book" element={<ProtectedRoute><BookingPage /></ProtectedRoute>} />
            <Route path="/chat" element={<ProtectedRoute><ChatPage /></ProtectedRoute>} />
            <Route path="/me" element={<ProtectedRoute><MyCarePage /></ProtectedRoute>} />
            <Route path="/follow-ups" element={<ProtectedRoute><FollowUpsPage /></ProtectedRoute>} />
            <Route path="/doctor/follow-ups" element={<ProtectedRoute><DoctorFollowUpsPage /></ProtectedRoute>} />
            <Route path="/intake" element={<ProtectedRoute><IntakePage /></ProtectedRoute>} />
            <Route path="/rx" element={<ProtectedRoute><PrescriptionPage /></ProtectedRoute>} />
            <Route path="/rate" element={<ProtectedRoute><ReviewPage /></ProtectedRoute>} />
            <Route path="/case" element={<ProtectedRoute><CasePanel /></ProtectedRoute>} />
            <Route path="/doctor/queue" element={<ProtectedRoute><DoctorQueuePage /></ProtectedRoute>} />
            <Route path="/doctor/settings" element={<ProtectedRoute><PracticeSettingsPage /></ProtectedRoute>} />
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin/team" element={<AdminRoute><AdminTeamPage /></AdminRoute>} />
            <Route path="/admin/invite" element={<AdminInviteRedeemPage />} />
            <Route path="/admin/invite/:code" element={<AdminInviteRedeemPage />} />
            <Route path="/admin/doctors" element={<AdminRoute><AdminDoctorsPage /></AdminRoute>} />
            <Route path="/admin/analytics" element={<AdminRoute><AdminAnalyticsPage /></AdminRoute>} />
<Route path="/admin/reports" element={<AdminRoute><AdminReportsPage /></AdminRoute>} />
            <Route path="*" element={<section className="card"><EmptyState emoji="ÃƒÂ°Ã…Â¸Ã‚Â§Ã‚Â­" title="Page not found" note="Use the navigation above." /></section>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
