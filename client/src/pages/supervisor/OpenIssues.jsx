import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/axios';
import Spinner from '../../components/Spinner';
import Icon from '../../components/Icon';

/** Returns a human-readable "X days ago" string. */
function ageLabel(dateStr) {
  if (!dateStr) return '';
  const ms = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(ms / (1000 * 60 * 60 * 24));
  if (days === 0) return 'Today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}

function ageBadgeColor(dateStr) {
  if (!dateStr) return 'secondary';
  const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24));
  if (days >= 7) return 'danger';
  if (days >= 3) return 'warning';
  return 'info';
}

export default function OpenIssues() {
  const [actions, setActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sort, setSort] = useState('date');  // 'date' | 'compliance' | 'issues'

  const fetchActions = useCallback(() => {
    setLoading(true);
    api.get('/actions/open')
      .then(({ data }) => setActions(data.actions))
      .catch((e) => setError(e.response?.data?.message || 'Failed to load'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { fetchActions(); }, [fetchActions]);

  const sorted = [...actions].sort((a, b) => {
    if (sort === 'compliance') {
      return (a.tripAuditId?.complianceScore ?? 100) - (b.tripAuditId?.complianceScore ?? 100);
    }
    if (sort === 'issues') {
      const aOpen = a.issues.filter((i) => i.status !== 'CLOSED').length;
      const bOpen = b.issues.filter((i) => i.status !== 'CLOSED').length;
      return bOpen - aOpen;
    }
    // Default: oldest first (most urgent)
    return new Date(a.createdAt) - new Date(b.createdAt);
  });

  return (
    <div className="page-shell">
      <div className="page-banner anim-fade-up">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <p className="section-label mb-1" style={{ color: '#8fe6dd' }}>Supervisor</p>
            <h2>Corrective Actions</h2>
            <p style={{ fontSize: '.9rem' }}>
              {actions.length > 0 ? `${actions.length} pending resolution` : 'All issues resolved'}
            </p>
          </div>
          <div className="banner-actions">
            <select
              className="form-select form-select-sm banner-select"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label="Sort corrective actions"
            >
              <option value="date">Sort: Oldest first</option>
              <option value="compliance">Sort: Lowest compliance</option>
              <option value="issues">Sort: Most issues</option>
            </select>
            <button className="banner-btn" onClick={fetchActions} disabled={loading}>
              <Icon name="refresh" size={15} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {loading ? <Spinner /> : (
        <>
          {sorted.length === 0 ? (
            <div className="audit-section-card empty-state">
              <div className="empty-icon"><Icon name="check" size={34} /></div>
              <h5 className="text-success">All Clear!</h5>
              <p className="text-muted mb-0">No open corrective actions. Keep up the good work!</p>
            </div>
          ) : (
            <>
            <div className="d-none d-md-block audit-log-panel">
              <div style={{ overflowX: 'auto' }}>
                <table className="table qr-table mb-0" style={{ minWidth: 720 }}>
                  <thead>
                    <tr>
                      <th>Ambulance</th>
                      <th>Type</th>
                      <th>Open issues</th>
                      <th>Age</th>
                      <th>EMT</th>
                      <th>Submitted</th>
                      <th>Compliance</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((action) => {
                      const audit = action.tripAuditId;
                      const openIssues = action.issues.filter((i) => i.status !== 'CLOSED');
                      const hasOverdue = openIssues.some((i) => i.isOverdue);
                      const openCount = openIssues.length;
                      const ageColor = ageBadgeColor(action.createdAt);
                      const ageTextClass = ageColor === 'danger' ? 'text-white' : 'text-dark';
                      const complianceScore = audit?.complianceScore ?? 0;
                      const complianceClass = complianceScore >= 80 ? 'success' : complianceScore >= 50 ? 'warning' : 'danger';

                      return (
                        <tr key={action._id}>
                          <td style={{ fontWeight: 700, color: 'var(--primary-dark)' }}>
                            {audit?.ambulanceNumberPlate ?? '—'}
                            {hasOverdue && (
                              <div className="mt-1">
                                <span className="badge bg-dark" style={{ fontSize: '.62rem' }}>OVERDUE</span>
                              </div>
                            )}
                          </td>
                          <td>
                            <span className="badge bg-dark" style={{ fontSize: '.75rem' }}>{audit?.ambulanceType ?? '—'}</span>
                          </td>
                          <td style={{ maxWidth: 260 }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '.25rem' }}>
                              {openIssues.slice(0, 2).map((issue) => (
                                <div key={issue.key} style={{ display: 'flex', alignItems: 'center', gap: '.35rem', fontSize: '.8125rem' }}>
                                  <span
                                    className={`badge bg-${issue.status === 'IN_PROGRESS' ? 'info text-dark' : issue.status === 'PENDING_VERIFICATION' ? 'primary' : 'warning text-dark'}`}
                                    style={{ fontSize: '.62rem', flexShrink: 0 }}
                                  >
                                    {issue.priority || issue.status}
                                  </span>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={issue.issueText}>{issue.issueText}</span>
                                </div>
                              ))}
                              {openCount > 2 && (
                                <span className="small text-muted">+{openCount - 2} more</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span className={`badge bg-${ageColor} ${ageTextClass}`} style={{ fontSize: '.75rem' }}>
                              {ageLabel(action.createdAt)}
                            </span>
                          </td>
                          <td style={{ fontSize: '.8125rem', color: 'var(--sidebar-text-dim)' }}>
                            {audit?.emtUserId?.name ?? '—'}
                          </td>
                          <td style={{ fontSize: '.8125rem', color: 'var(--sidebar-text-dim)' }}>
                            {audit?.submittedAt ? new Date(audit.submittedAt).toLocaleDateString() : '—'}
                          </td>
                          <td>
                            <span className={`fw-bold text-${complianceClass}`} style={{ fontSize: '.875rem' }}>
                              {complianceScore}%
                            </span>
                          </td>
                          <td>
                            {audit?._id ? (
                              <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                                <Link
                                  to={`/supervisor/actions/${audit._id}`}
                                  className="btn btn-warning btn-sm fw-semibold"
                                  style={{ fontSize: '.75rem' }}
                                >
                                  ⚠️ Resolve
                                </Link>
                                <Link
                                  to={`/audits/${audit._id}`}
                                  className="btn btn-outline-secondary btn-sm"
                                  style={{ fontSize: '.75rem' }}
                                >
                                  View Audit
                                </Link>
                              </div>
                            ) : (
                              <span className="small text-muted">Audit missing</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile: stacked cards */}
            <div className="d-md-none d-flex flex-column gap-3">
              {sorted.map((action) => {
                const audit = action.tripAuditId;
                const openIssues = action.issues.filter((i) => i.status !== 'CLOSED');
                const ageColor = ageBadgeColor(action.createdAt);
                const ageTextClass = ageColor === 'danger' ? 'text-white' : 'text-dark';
                const complianceScore = audit?.complianceScore ?? 0;
                const complianceClass = complianceScore >= 80 ? 'success' : complianceScore >= 50 ? 'warning' : 'danger';

                return (
                  <div key={action._id} className="audit-log-card">
                    <div>
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <span className="audit-log-card-plate">{audit?.ambulanceNumberPlate ?? '—'}</span>
                        <span className={`badge bg-${ageColor} ${ageTextClass}`}>
                          {ageLabel(action.createdAt)}
                        </span>
                      </div>
                      <div className="d-flex flex-wrap gap-2 small text-muted mb-2">
                        <span className="badge bg-dark">{audit?.ambulanceType ?? '—'}</span>
                        <span>{audit?.emtUserId?.name ?? '—'}</span>
                        <span className={`fw-bold text-${complianceClass}`}>{complianceScore}%</span>
                      </div>
                      <div className="small mb-3">
                        {openIssues.slice(0, 2).map((issue) => (
                          <div key={issue.key} className="text-truncate">• {issue.issueText}</div>
                        ))}
                        {openIssues.length > 2 && (
                          <div className="text-muted">+{openIssues.length - 2} more open issue(s)</div>
                        )}
                      </div>
                      {audit?._id ? (
                        <div className="d-flex gap-2">
                          <Link to={`/supervisor/actions/${audit._id}`} className="btn btn-warning btn-sm fw-semibold flex-grow-1">
                            <Icon name="alert" size={14} /> Resolve
                          </Link>
                          <Link to={`/audits/${audit._id}`} className="btn btn-outline-secondary btn-sm">
                            Audit
                          </Link>
                        </div>
                      ) : (
                        <span className="small text-muted">Audit missing</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
