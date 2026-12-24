import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';

/** Animated counter that counts up from 0 to value. */
function Counter({ value }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let start = 0;
    const duration = 900;
    const step = 16;
    const increment = value / (duration / step);
    const timer = setInterval(() => {
      start += increment;
      if (start >= value) { setDisplay(value); clearInterval(timer); }
      else setDisplay(Math.floor(start));
    }, step);
    return () => clearInterval(timer);
  }, [value]);
  return <>{display}</>;
}

const STAT_DEFS = [
  { key: 'ambulances', label: 'Ambulances',     icon: 'ambulance', color: '#1d5fd6', bg: '#eaf1fe' },
  { key: 'audits',     label: 'Total Audits',   icon: 'clipboard', color: '#7c3aed', bg: '#f2ecfe' },
  { key: 'needAction', label: 'Need Action',    icon: 'alert',     color: '#d98207', bg: '#fff5e4' },
  { key: 'avgScore',   label: 'Avg Compliance', icon: 'activity',  color: '#0f9d63', bg: '#e6f8ef', suffix: '%' },
];

const ROLE_QUICK_LINKS = {
  ADMIN: [
    { to: '/admin/ambulances', icon: 'ambulance', label: 'Manage Ambulances',  desc: 'Register, update & generate QR codes' },
    { to: '/admin/templates',  icon: 'template',  label: 'Checklist Templates', desc: 'Build & activate audit templates' },
    { to: '/admin/users',      icon: 'users',     label: 'User Management',     desc: 'Add & manage system users' },
    { to: '/reports',          icon: 'chart',     label: 'CQI Reports',         desc: 'Export compliance reports' },
  ],
  SUPERVISOR: [
    { to: '/supervisor/actions', icon: 'alert',     label: 'Open Issues',  desc: 'Review & close corrective actions' },
    { to: '/audits',             icon: 'clipboard', label: 'Audit Log',    desc: 'View all submitted audits' },
    { to: '/reports',            icon: 'chart',     label: 'CQI Reports',  desc: 'Compliance quality reports' },
  ],
  EMT: [
    { to: '/scan',   icon: 'scan',      label: 'Start Audit', desc: 'Scan QR code or enter plate manually' },
    { to: '/audits', icon: 'clipboard', label: 'My Audits',   desc: 'View your submission history' },
  ],
  ASSESSOR_VIEW: [
    { to: '/reports', icon: 'chart',     label: 'CQI Reports', desc: 'View compliance quality reports' },
    { to: '/audits',  icon: 'clipboard', label: 'Audit Log',   desc: 'Browse all audit records' },
  ],
};

const ROLE_LABEL = {
  ADMIN: 'Administrator',
  SUPERVISOR: 'Supervisor',
  EMT: 'EMT',
  ASSESSOR_VIEW: 'Assessor',
};

export default function Dashboard() {
  const { user, hasRole } = useAuth();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/dashboard/summary', { signal: controller.signal })
      .then(({ data }) => {
        setStats(data?.summary ?? { ambulances: 0, audits: 0, needAction: 0, avgScore: 0 });
      })
      .catch((err) => {
        if (err.code === 'ERR_CANCELED') return;
        setStats({ ambulances: 0, audits: 0, needAction: 0, avgScore: 0 });
      });
    return () => controller.abort();
  }, []);

  const links = ROLE_QUICK_LINKS[user?.role] || ROLE_QUICK_LINKS.ASSESSOR_VIEW;
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';
  const showStats = hasRole('ADMIN', 'SUPERVISOR', 'ASSESSOR_VIEW');
  const roleLabel = ROLE_LABEL[user?.role] || user?.role?.replace('_', ' ') || '';

  return (
    <div className="page-shell">
      {/* Hero greeting */}
      <section className="dash-hero anim-fade-up">
        <div className="dash-hero-top">
          <div style={{ minWidth: 0 }}>
            <div className="dash-hero-eyebrow">
              <Icon name="sparkles" size={13} /> Medical Operations
            </div>
            <h2 className="dash-hero-title">
              {greeting}, {user?.name} 👋
            </h2>
            <p className="dash-hero-sub">
              <span>{roleLabel}</span>
              <span aria-hidden>·</span>
              <span>{user?.station || 'No station assigned'}</span>
            </p>
          </div>
          <span className="dash-hero-chip">
            <Icon name="shield" size={14} /> {roleLabel}
          </span>
        </div>

        {hasRole('EMT') && (
          <Link to="/scan" className="dash-hero-cta">
            <Icon name="camera" size={17} />
            Start an audit
            <Icon name="arrowRight" size={16} />
          </Link>
        )}
      </section>

      {/* KPI stat cards */}
      {showStats && (
        <div className="kpi-grid">
          {STAT_DEFS.map((s, i) => (
            <div
              key={s.key}
              className={`kpi-card anim-fade-up anim-delay-${i + 1}`}
              style={{ '--kpi-color': s.color, '--kpi-bg': s.bg }}
            >
              <div className="kpi-card-icon">
                <Icon name={s.icon} size={20} />
              </div>
              <div className="kpi-card-value">
                {stats ? <Counter value={stats[s.key]} /> : '—'}{s.suffix ?? ''}
              </div>
              <div className="kpi-card-label">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Quick access + side panel */}
      <div className="dash-grid">
        <div className="dash-panel anim-fade-up anim-delay-2">
          <div className="dash-panel-head">
            <div className="dash-panel-title">
              <span className="dash-panel-title-icon"><Icon name="sparkles" size={16} /></span>
              Quick Access
            </div>
            <span className="dash-panel-sub">{links.length} shortcuts</span>
          </div>
          <div className="quick-grid">
            {links.map((link, i) => (
              <Link key={link.to + i} to={link.to} className="quick-card">
                <span className="quick-card-icon"><Icon name={link.icon} size={19} /></span>
                <span style={{ minWidth: 0 }}>
                  <span className="quick-card-title" style={{ display: 'block' }}>{link.label}</span>
                  <span className="quick-card-desc" style={{ display: 'block' }}>{link.desc}</span>
                </span>
                <span className="quick-card-arrow"><Icon name="chevronRight" size={17} /></span>
              </Link>
            ))}
          </div>
        </div>

        <aside className="anim-fade-up anim-delay-3">
          {hasRole('EMT') ? (
            <div className="dash-side-panel">
              <div className="dash-side-title">Ready for your next audit?</div>
              <p className="dash-side-text">
                Scan the QR sticker on any ambulance to open its checklist and start.
              </p>
              <Link to="/scan" className="dash-side-btn">
                <Icon name="camera" size={16} /> Open scanner
              </Link>
            </div>
          ) : (
            <div className="dash-side-panel">
              <div className="dash-side-title">
                {user?.role === 'ADMIN' ? 'Keep the fleet audit-ready' : 'Quality insights at a glance'}
              </div>
              <p className="dash-side-text">
                {user?.role === 'ADMIN'
                  ? 'Review ambulances, manage templates and keep every QR code current.'
                  : 'Track compliance trends and resolve open corrective actions quickly.'}
              </p>
              <Link to={user?.role === 'ADMIN' ? '/admin/ambulances' : '/reports'} className="dash-side-btn">
                {user?.role === 'ADMIN' ? 'Manage fleet' : 'Open reports'}
                <Icon name="arrowRight" size={15} />
              </Link>
            </div>
          )}

          <div className="dash-role-card">
            <div className="section-label" style={{ marginBottom: '.6rem' }}>Session</div>
            <div className="dash-role-row">
              <span className="dash-role-key">Signed in as</span>
              <span className="dash-role-val">{user?.name || 'User'}</span>
            </div>
            <div className="dash-role-row">
              <span className="dash-role-key">Role</span>
              <span className="dash-role-val">{roleLabel}</span>
            </div>
            <div className="dash-role-row">
              <span className="dash-role-key">Station</span>
              <span className="dash-role-val">{user?.station || 'Not set'}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
