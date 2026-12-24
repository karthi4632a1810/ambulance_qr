/**
 * Shown after an EMT successfully submits an audit.
 * Receives the audit result via React Router location.state.
 */
import { useLocation, Link, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import Icon from '../../components/Icon';

const STATUS_LABEL = {
  SUBMITTED: { icon: 'check', text: 'Submitted — No issues found', tone: 'success' },
  NEED_ACTION: { icon: 'alert', text: 'Needs Corrective Action', tone: 'warning' },
};

export default function AuditSuccess() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();

  // Guard: if accessed directly without state, redirect cleanly
  useEffect(() => {
    if (!state?.audit) navigate(user ? '/audits' : '/login', { replace: true });
  }, [state, navigate, user]);

  if (!state?.audit) return null;

  const { audit } = state;
  const status = STATUS_LABEL[audit.status] || STATUS_LABEL.SUBMITTED;
  const isNeedAction = audit.status === 'NEED_ACTION';
  const scoreColor = audit.complianceScore >= 80 ? '#0f9d63' : audit.complianceScore >= 50 ? '#d98207' : '#e11d48';

  return (
    <div className="row justify-content-center audit-success-wrap" style={{ padding: '1rem' }}>
      <div className="col-12 col-md-8 col-lg-5 px-0">

        {/* Hero card */}
        <div className="success-card anim-fade-up">
          <div className="success-card-banner">
            <div className="success-icon">
              <Icon name={status.icon} size={30} strokeWidth={2.2} />
            </div>
            <h2>Audit Submitted!</h2>
            <p className="mb-0" style={{ color: '#cfe0fb', fontSize: '.875rem' }}>{status.text}</p>
          </div>

          <div className="card-body py-4">
            {/* Compliance donut */}
            <div className="my-2 position-relative d-inline-flex align-items-center justify-content-center">
              <svg width="132" height="132" viewBox="0 0 120 120">
                <circle cx="60" cy="60" r="50" fill="none" stroke="#e9eff7" strokeWidth="12" />
                <circle
                  cx="60" cy="60" r="50" fill="none"
                  stroke={scoreColor}
                  strokeWidth="12"
                  strokeDasharray={`${(audit.complianceScore / 100) * 314} 314`}
                  strokeLinecap="round"
                  transform="rotate(-90 60 60)"
                  className="compliance-circle-anim"
                  style={{ '--dash-end': `${314 - (audit.complianceScore / 100) * 314}` }}
                />
                <text x="50%" y="50%" textAnchor="middle" dy="0.35em" fontSize="24" fontWeight="800" fill="#0b1b33" fontFamily="Plus Jakarta Sans, Inter, sans-serif">
                  {audit.complianceScore}%
                </text>
              </svg>
            </div>
            <p className="section-label mb-0">Compliance Score</p>
          </div>
        </div>

        {/* Stats row */}
        <div className="row g-2 mb-3">
          <div className="col-4">
            <div className="audit-stat-tile">
              <div className="audit-stat-tile-value">{audit.responses?.length ?? '—'}</div>
              <div className="audit-stat-tile-label">Answers</div>
            </div>
          </div>
          <div className="col-4">
            <div className="audit-stat-tile">
              <div
                className="audit-stat-tile-value"
                style={{ color: audit.nonComplianceCount > 0 ? 'var(--danger)' : 'var(--success)' }}
              >
                {audit.nonComplianceCount}
              </div>
              <div className="audit-stat-tile-label">Non-Compliant</div>
            </div>
          </div>
          <div className="col-4">
            <div className="audit-stat-tile">
              <div style={{ height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span className={`badge ${isNeedAction ? 'bg-warning text-dark' : 'bg-success'}`}>{audit.status}</span>
              </div>
              <div className="audit-stat-tile-label">Status</div>
            </div>
          </div>
        </div>

        {isNeedAction && (
          <div className="alert alert-warning small">
            <strong>⚠️ Corrective action required.</strong> This audit has been flagged for supervisor review in Open Issues.
          </div>
        )}

        {/* CTA buttons */}
        <div className="d-grid gap-2">
          {user ? (
            <>
              <Link to="/scan" className="btn-hero btn-lg">
                <Icon name="camera" size={18} /> Start Another Audit
              </Link>
              <Link to="/audits" className="btn btn-outline-secondary">
                <Icon name="clipboard" size={16} /> View Audit Log
              </Link>
            </>
          ) : (
            <>
              <Link to="/login?returnTo=%2Fscan" className="btn-hero btn-lg">
                <Icon name="shield" size={18} /> Sign In to Start Another Audit
              </Link>
              <Link to="/login?returnTo=%2Faudits" className="btn btn-outline-secondary">
                Sign In to View Audit Log
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
