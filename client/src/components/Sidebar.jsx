import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Icon from './Icon';

const MENU = [
  {
    label: 'Overview',
    items: [
      { to: '/dashboard', icon: 'dashboard', label: 'Dashboard' },
    ],
  },
  {
    label: 'Field Work',
    roles: ['EMT'],
    items: [
      { to: '/scan',   icon: 'scan',      label: 'Scan QR' },
      { to: '/audits', icon: 'clipboard', label: 'My Audits' },
    ],
  },
  {
    label: 'Administration',
    roles: ['ADMIN'],
    items: [
      { to: '/admin/ambulances', icon: 'ambulance', label: 'Ambulances' },
      { to: '/admin/templates',  icon: 'template',  label: 'Templates' },
      { to: '/admin/users',      icon: 'users',     label: 'User Management' },
    ],
  },
  {
    label: 'Supervisor',
    roles: ['SUPERVISOR', 'ADMIN'],
    items: [
      { to: '/supervisor/actions', icon: 'alert',     label: 'Open Issues' },
      { to: '/audits',             icon: 'clipboard', label: 'Audit Log' },
    ],
  },
  {
    label: 'Insights',
    roles: ['SUPERVISOR', 'ADMIN', 'ASSESSOR_VIEW'],
    items: [
      { to: '/reports', icon: 'chart', label: 'CQI Report' },
    ],
  },
  {
    label: 'Records',
    roles: ['ASSESSOR_VIEW'],
    items: [
      { to: '/audits', icon: 'clipboard', label: 'Audit Log' },
    ],
  },
];

const ROLE_META = {
  ADMIN:         { label: 'Administrator', color: '#4f46e5' },
  SUPERVISOR:    { label: 'Supervisor',    color: '#0891b2' },
  EMT:           { label: 'EMT',           color: '#059669' },
  ASSESSOR_VIEW: { label: 'Assessor',      color: '#7c3aed' },
};

export default function Sidebar({ mobileOpen, onMobileClose, isMobile, onNavClick }) {
  const { user, logout, hasRole } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    toast('Signed out', 'info');
    navigate('/login');
    onNavClick?.();
  };

  const seenItems = new Set();
  const visibleGroups = MENU
    .filter((g) => !g.roles || g.roles.some((r) => hasRole(r)))
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => {
        if (seenItems.has(item.to)) return false;
        seenItems.add(item.to);
        return true;
      }),
    }))
    .filter((g) => g.items.length > 0);

  const rm = ROLE_META[user?.role] || ROLE_META.EMT;
  const W = isMobile ? 272 : 248;
  const showAsOverlay = isMobile && mobileOpen;

  return (
    <>
      {/* Mobile backdrop */}
      {isMobile && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Close menu"
          className={`sidebar-backdrop ${mobileOpen ? 'sidebar-backdrop--open' : ''}`}
          onClick={onMobileClose}
          onKeyDown={(e) => e.key === 'Enter' && onMobileClose()}
        />
      )}
      <aside
        className={`sidebar-aside ${isMobile ? 'sidebar-aside--mobile' : ''} ${showAsOverlay ? 'sidebar-aside--open' : ''}`}
        style={{
          position: 'fixed', top: 0, left: 0, bottom: 0,
          width: W,
          zIndex: 1040,
          display: 'flex', flexDirection: 'column',
          transition: isMobile ? 'transform .25s cubic-bezier(.4,0,.2,1)' : 'width .22s cubic-bezier(.4,0,.2,1)',
          overflow: 'hidden',
        }}
      >
        {/* Brand */}
        <div className="sidebar-brand">
          <div className="sidebar-brand-logo" aria-hidden>
            <Icon name="ambulance" size={20} strokeWidth={1.9} />
          </div>
          <div style={{ flex: 1, overflow: 'hidden', minWidth: 0 }}>
            <div className="sidebar-brand-title">AmbulanceQR</div>
            <div className="sidebar-brand-sub">Audit System</div>
          </div>
          {isMobile && (
            <button
              type="button"
              onClick={onMobileClose}
              className="sidebar-close-mobile"
              aria-label="Close menu"
            >
              <Icon name="close" size={17} />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="sidebar-nav">
          {visibleGroups.map((group) => (
            <div key={group.label} style={{ marginBottom: '.2rem' }}>
              <div className="sidebar-group-label">{group.label}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to + group.label}
                  to={item.to}
                  end={item.to === '/dashboard'}
                  onClick={onNavClick}
                  className={({ isActive }) =>
                    [
                      'sidebar-link',
                      isActive && 'sidebar-link--active',
                      isMobile && 'sidebar-link--touch',
                    ]
                      .filter(Boolean)
                      .join(' ')
                  }
                >
                  <span className="sidebar-link-icon">
                    <Icon name={item.icon} size={18} />
                  </span>
                  <span className="sidebar-link-label">{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* Account */}
        <div className="sidebar-foot">
          <div className="sidebar-user">
            <div className="sidebar-user-avatar" title={user?.name}>
              {user?.name?.charAt(0).toUpperCase() || '?'}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="sidebar-user-name">{user?.name || 'User'}</div>
              <div className="sidebar-user-role">{rm.label}</div>
            </div>
          </div>
          <button type="button" className="sidebar-signout" onClick={handleLogout}>
            <Icon name="logout" size={17} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
