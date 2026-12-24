import { useState, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ProtectedRoute from './components/ProtectedRoute';
import Sidebar from './components/Sidebar';
import MobileBottomNav, { MOBILE_BREAKPOINT } from './components/MobileBottomNav';
import Spinner from './components/Spinner';
import Icon from './components/Icon';

// Route-level code splitting
const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const AuditLanding = lazy(() => import('./pages/emt/AuditLanding'));
const AuditScan = lazy(() => import('./pages/emt/AuditScan'));
const AuditFill = lazy(() => import('./pages/emt/AuditFill'));
const AuditSuccess = lazy(() => import('./pages/emt/AuditSuccess'));
const AmbulanceMaster = lazy(() => import('./pages/admin/AmbulanceMaster'));
const TemplateBuilder = lazy(() => import('./pages/admin/TemplateBuilder'));
const UserManagement = lazy(() => import('./pages/admin/UserManagement'));
const OpenIssues = lazy(() => import('./pages/supervisor/OpenIssues'));
const CloseAction = lazy(() => import('./pages/supervisor/CloseAction'));
const CQIReport = lazy(() => import('./pages/reports/CQIReport'));
const AuditLog = lazy(() => import('./pages/AuditLog'));
const AuditDetail = lazy(() => import('./pages/AuditDetail'));

const PR = ({ roles, children }) => (
  <ProtectedRoute roles={roles}>{children}</ProtectedRoute>
);

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Suspense fallback={<Spinner text="Loading page…" />}>
          <Routes>
            <Route path="/audit-success" element={<AuditSuccess />} />
            <Route path="/login" element={<Login />} />
            <Route path="/*" element={<AuthedLayout />} />
          </Routes>
        </Suspense>
      </ToastProvider>
    </AuthProvider>
  );
}

/** Sidebar shell + all protected routes. */
function AuthedLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT);
  const { user } = useAuth();
  const location = useLocation();

  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < MOBILE_BREAKPOINT;
      setIsMobile(mobile);
      if (!mobile) setMobileMenuOpen(false);
    };
    window.addEventListener('resize', onResize);
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /* Redirect unauthenticated users */
  if (!user) {
    const path = location.pathname + location.search;
    const loginWithReturnTo = `/login?returnTo=${encodeURIComponent(path)}`;
    return <Navigate to={loginWithReturnTo} replace />;
  }

  /* Desktop: sidebar always expanded (no shrink). Mobile: overlay only. */
  const sideW = isMobile ? 0 : 248;

  return (
    <div className="app-layout" style={{ display: 'flex', minHeight: '100vh', background: 'var(--slate-50)' }}>
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
        isMobile={isMobile}
        onNavClick={() => setMobileMenuOpen(false)}
      />

      <main
        className={`app-main ${isMobile ? 'app-main--mobile' : ''}`}
        style={{
          marginLeft: sideW,
          flex: 1,
          minWidth: 0,
          transition: 'margin-left .22s cubic-bezier(.4,0,.2,1)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top navigation bar */}
        <header className="app-header app-navbar">
          <div className="app-header-left">
            {isMobile && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="sidebar-toggle-mobile"
                aria-label="Open menu"
              >
                <Icon name="menu" size={19} aria-hidden />
              </button>
            )}
            <div className="app-header-logo" aria-hidden>
              <Icon name="ambulance" size={21} strokeWidth={1.9} />
            </div>
            <div className="app-brand">
              <span className="app-brand-title">Ambulance QR Audit</span>
              {!isMobile && <span className="app-brand-subtitle">Medical Operations</span>}
            </div>
          </div>

          <div className="app-header-right">
            {user?.station && !isMobile && (
              <span className="app-header-station">
                <Icon name="pin" size={13} aria-hidden /> {user.station}
              </span>
            )}
            {!isMobile && (
              <span className="app-header-role">{user?.role?.replace('_', ' ') ?? ''}</span>
            )}
            <div className="app-header-user">
              <span className="app-header-avatar" aria-hidden>
                {user?.name?.charAt(0).toUpperCase() ?? '?'}
              </span>
              <span className="app-header-name">{user?.name ?? 'User'}</span>
            </div>
          </div>
        </header>

        {/* Page content — extra bottom padding on mobile for bottom nav */}
        <div className={`app-content ${isMobile ? 'app-content--mobile' : ''}`}>
          <Routes>
            <Route path="/audit/:numberPlate"          element={<PR><AuditLanding /></PR>} />
            <Route path="/audit/:numberPlate/fill"     element={<PR roles={['EMT']}><AuditFill /></PR>} />
            <Route path="/scan"                        element={<PR roles={['EMT']}><AuditScan /></PR>} />
            <Route path="/admin/ambulances"            element={<PR roles={['ADMIN']}><AmbulanceMaster /></PR>} />
            <Route path="/admin/templates"             element={<PR roles={['ADMIN']}><TemplateBuilder /></PR>} />
            <Route path="/admin/users"                 element={<PR roles={['ADMIN']}><UserManagement /></PR>} />
            <Route path="/supervisor/actions"          element={<PR roles={['SUPERVISOR','ADMIN']}><OpenIssues /></PR>} />
            <Route path="/supervisor/actions/:auditId" element={<PR roles={['SUPERVISOR','ADMIN']}><CloseAction /></PR>} />
            <Route path="/reports"                     element={<PR roles={['SUPERVISOR','ADMIN','ASSESSOR_VIEW']}><CQIReport /></PR>} />
            <Route path="/audits"                      element={<PR><AuditLog /></PR>} />
            <Route path="/audits/:id"                  element={<PR><AuditDetail /></PR>} />
            <Route path="/dashboard"                   element={<PR><Dashboard /></PR>} />
            <Route path="/"                            element={<PR><Dashboard /></PR>} />
            <Route path="*"                            element={<Navigate to="/" replace />} />
          </Routes>
        </div>

        {/* Mobile bottom navigation */}
        <MobileBottomNav isMobile={isMobile} onOpenMenu={() => setMobileMenuOpen(true)} />
      </main>
    </div>
  );
}
