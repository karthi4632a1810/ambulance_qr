/**
 * /audits/:id — Full detail view of a single audit.
 * Shows: ambulance info, trip meta, all responses with labels,
 *        compliance summary, and corrective action (if any).
 */
import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import api from '../api/axios';
import Spinner from '../components/Spinner';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

/** Opens protected /uploads/... evidence via authenticated blob request (or safe http/https URL). */
function EvidenceButton({ url, className = 'btn btn-xs btn-outline-secondary btn-sm small py-0 px-2' }) {
  const toast = useToast();
  const [opening, setOpening] = useState(false);

  const handleOpen = async () => {
    if (!url) return;
    if (url.startsWith('/uploads/')) {
      const filename = url.slice('/uploads/'.length);
      setOpening(true);
      try {
        const res = await api.get(`/uploads/${encodeURIComponent(filename)}`, {
          responseType: 'blob',
        });
        const objectUrl = URL.createObjectURL(res.data);
        const win = window.open(objectUrl, '_blank', 'noopener,noreferrer');
        if (!win) {
          const a = document.createElement('a');
          a.href = objectUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      } catch (err) {
        toast(err.response?.data?.message || 'Unable to load evidence photo', 'error');
      } finally {
        setOpening(false);
      }
      return;
    }

    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      toast('Invalid evidence link', 'error');
    }
  };

  return (
    <button type="button" onClick={handleOpen} disabled={opening} className={className}>
      {opening ? 'Loading…' : '📎 Evidence'}
    </button>
  );
}

function ResponseRow({ question, response }) {
  const val = response?.value;
  const qType = response?.questionType || question?.type;
  const qLabel = response?.questionLabel || question?.label || response?.key;
  const isYesNo = qType === 'YESNO';
  const isNo = isYesNo && val === 'NO';
  const urls = Array.isArray(response?.evidenceUrls) && response.evidenceUrls.length > 0
    ? response.evidenceUrls
    : response?.evidenceUrl
      ? [response.evidenceUrl]
      : [];

  return (
    <tr className={isNo ? 'table-danger' : ''}>
      <td className="small text-muted align-top" style={{ width: 28 }}>{question?.order != null ? question.order + 1 : '—'}</td>
      <td className="small align-top">
        <div>{qLabel}</div>
        {response?.category && response.category !== 'General' && (
          <span className="badge bg-light text-secondary border mt-1" style={{ fontSize: '.62rem' }}>
            {response.category}
          </span>
        )}
      </td>
      <td className="align-top">
        {isYesNo ? (
          <span className={`badge bg-${val === 'YES' ? 'success' : val === 'NO' ? 'danger' : 'secondary'}`}>
            {val === 'NA' ? 'N/A' : (val ?? '—')}
          </span>
        ) : qType === 'PHOTO' ? (
          <span className="small text-muted">{urls.length > 0 ? 'Photo attached' : '—'}</span>
        ) : (
          <span className="small">{val ?? <span className="text-muted">—</span>}</span>
        )}
      </td>
      <td className="align-top">
        <div className="d-flex flex-wrap gap-1">
          {urls.map((u, idx) => (
            <EvidenceButton key={u + idx} url={u} />
          ))}
        </div>
      </td>
    </tr>
  );
}

function ResponseCard({ question, response }) {
  const val = response?.value;
  const qType = response?.questionType || question?.type;
  const qLabel = response?.questionLabel || question?.label || response?.key;
  const isYesNo = qType === 'YESNO';
  const isNo = isYesNo && val === 'NO';
  const urls = Array.isArray(response?.evidenceUrls) && response.evidenceUrls.length > 0
    ? response.evidenceUrls
    : response?.evidenceUrl
      ? [response.evidenceUrl]
      : [];

  return (
    <div className={`audit-response-card ${isNo ? 'audit-response-card--no' : ''}`}>
      <div className="audit-response-card-num">{question?.order != null ? question.order + 1 : '—'}</div>
      <div className="audit-response-card-body">
        <div className="audit-response-card-label">{qLabel}</div>
        <div className="audit-response-card-answer">
          {isYesNo ? (
            <span className={`badge bg-${val === 'YES' ? 'success' : val === 'NO' ? 'danger' : 'secondary'}`}>
              {val === 'NA' ? 'N/A' : (val ?? '—')}
            </span>
          ) : qType === 'PHOTO' ? (
            <span className="small text-muted">{urls.length > 0 ? 'Photo attached' : '—'}</span>
          ) : (
            <span className="small">{val ?? <span className="text-muted">—</span>}</span>
          )}
        </div>
        <div className="d-flex flex-wrap gap-1 mt-1">
          {urls.map((u, idx) => (
            <EvidenceButton key={u + idx} url={u} className="audit-response-card-evidence border-0" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function AuditDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hasRole } = useAuth();

  const [audit, setAudit] = useState(null);
  const [action, setAction] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/audits/${id}`)
      .then(({ data }) => {
        setAudit(data.audit);
        setAction(data.correctiveAction);
      })
      .catch((e) => setError(e.response?.data?.message || 'Audit not found'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <Spinner text="Loading audit…" />;
  if (error)   return <div className="container"><div className="alert alert-danger mt-4">{error}</div></div>;

  const template = audit.templateId;
  const questionMap = Object.fromEntries((template?.questions ?? []).map((q) => [q.key, q]));
  const status = audit.status;

  return (
    <div className="page-shell audit-detail-shell">
      <div className="audit-detail-header">
        <button type="button" className="audit-detail-back" onClick={() => navigate(-1)} aria-label="Go back">
          ← Back
        </button>
        <h3 className="audit-detail-title">Audit Detail</h3>
        <span className={`audit-detail-status-badge status-${status}`}>
          {status}
        </span>
      </div>

      <div className="row g-4 audit-detail-row">
        {/* ── Left column ── */}
        <div className="col-12 col-lg-4">
          {/* Ambulance / audit meta */}
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-header bg-danger text-white fw-bold">Ambulance</div>
            <div className="card-body">
              <h4 className="fw-bold text-danger">{audit.ambulanceNumberPlate}</h4>
              <span className="badge bg-dark me-2">{audit.ambulanceType}</span>
              <hr />
              <dl className="row mb-0 small">
                <dt className="col-5 text-muted">EMT</dt>
                <dd className="col-7">{audit.emtUserId?.name ?? '—'}</dd>
                <dt className="col-5 text-muted">Submitted</dt>
                <dd className="col-7">{audit.submittedAt ? new Date(audit.submittedAt).toLocaleString() : '—'}</dd>
                <dt className="col-5 text-muted">Template</dt>
                <dd className="col-7">{audit.templateName ?? template?.name ?? '—'} v{audit.templateVersion ?? template?.version ?? '—'}</dd>
              </dl>
            </div>
          </div>

          {/* Trip meta */}
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-header bg-white fw-bold">Trip Info</div>
            <div className="card-body">
              <dl className="row mb-0 small">
                <dt className="col-5 text-muted">Patient ID</dt>
                <dd className="col-7">{audit.tripMeta?.patientId || '—'}</dd>
                <dt className="col-5 text-muted">Trip Type</dt>
                <dd className="col-7">{audit.tripMeta?.tripType || '—'}</dd>
                <dt className="col-5 text-muted">From</dt>
                <dd className="col-7">{audit.tripMeta?.from || '—'}</dd>
                <dt className="col-5 text-muted">To</dt>
                <dd className="col-7">{audit.tripMeta?.to || '—'}</dd>
                {(audit.tripMeta?.distanceText || audit.tripMeta?.durationText) && (
                  <>
                    <dt className="col-5 text-muted">Distance</dt>
                    <dd className="col-7">{audit.tripMeta?.distanceText || '—'}</dd>
                    <dt className="col-5 text-muted">Est. Time</dt>
                    <dd className="col-7">{audit.tripMeta?.durationText || '—'}</dd>
                  </>
                )}
                {audit.geo?.latitude != null && audit.geo?.longitude != null && (
                  <>
                    <dt className="col-5 text-muted">GPS</dt>
                    <dd className="col-7 small font-monospace">
                      {audit.geo.latitude.toFixed(5)}, {audit.geo.longitude.toFixed(5)}
                    </dd>
                  </>
                )}
              </dl>
            </div>
          </div>

          {/* Compliance summary */}
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-header bg-white fw-bold">Compliance</div>
            <div className="card-body text-center">
              <svg width="100" height="100" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="40" fill="none" stroke="#e9ecef" strokeWidth="12" />
                <circle
                  cx="50" cy="50" r="40" fill="none"
                  stroke={audit.complianceScore >= 80 ? '#198754' : audit.complianceScore >= 50 ? '#ffc107' : '#dc3545'}
                  strokeWidth="12"
                  strokeDasharray={`${(audit.complianceScore / 100) * 251} 251`}
                  strokeLinecap="round"
                  transform="rotate(-90 50 50)"
                />
                <text x="50%" y="50%" textAnchor="middle" dy="0.35em" fontSize="18" fontWeight="bold">
                  {audit.complianceScore}%
                </text>
              </svg>
              <div className="mt-2 small text-muted">
                {audit.nonComplianceCount} non-compliant item{audit.nonComplianceCount !== 1 ? 's' : ''}
              </div>
            </div>
          </div>

          {/* Supervisor action */}
          {hasRole('SUPERVISOR', 'ADMIN') && status === 'NEED_ACTION' && (
            <Link to={`/supervisor/actions/${audit._id}`} className="btn btn-warning w-100 fw-semibold audit-detail-action-btn">
              ⚠️ Resolve Corrective Action
            </Link>
          )}
        </div>

        {/* ── Right column: responses ── */}
        <div className="col-12 col-lg-8">
          <div className="card border-0 shadow-sm mb-4 audit-responses-card">
            <div className="card-header bg-white d-flex justify-content-between align-items-center audit-responses-header">
              <span className="fw-bold">Checklist Responses ({audit.responses.length})</span>
              {audit.nonComplianceCount > 0 && (
                <span className="badge bg-danger">{audit.nonComplianceCount} NO answers</span>
              )}
            </div>
            {/* Desktop: table */}
            <div className="d-none d-md-block table-responsive">
              <table className="table table-sm table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>#</th><th>Question</th><th>Answer</th><th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {(audit.responses ?? []).map((r) => (
                    <ResponseRow
                      key={r.key}
                      question={questionMap[r.key]}
                      response={r}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {/* Mobile: card list */}
            <div className="d-md-none audit-responses-list">
              {(audit.responses ?? []).map((r) => (
                <ResponseCard key={r.key} question={questionMap[r.key]} response={r} />
              ))}
            </div>
          </div>

          {/* Corrective action details */}
          {action && (
            <div className="card border-0 shadow-sm">
              <div className={`card-header fw-bold ${action.closedAt ? 'bg-success text-white' : 'bg-warning'}`}>
                Corrective Action — {action.closedAt ? '✅ Resolved' : '⚠️ Pending'}
              </div>
              <div className="card-body">
                {(action.issues ?? []).map((issue) => (
                  <div key={issue.key} className="border-bottom pb-3 mb-3">
                    <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                      <span className={`badge bg-${issue.status === 'CLOSED' ? 'success' : issue.status === 'IN_PROGRESS' ? 'info text-dark' : 'danger'}`}>
                        {issue.status}
                      </span>
                      {issue.priority && (
                        <span className={`badge bg-${issue.priority === 'CRITICAL' || issue.priority === 'HIGH' ? 'danger' : 'secondary'}`}>
                          {issue.priority}
                        </span>
                      )}
                      {issue.dueDate && issue.status !== 'CLOSED' && new Date(issue.dueDate) < new Date() && (
                        <span className="badge bg-dark">OVERDUE</span>
                      )}
                      <strong className="small">{issue.issueText}</strong>
                    </div>
                    <div className="small text-muted d-flex flex-wrap gap-3 mb-1">
                      {issue.assignedTo?.name && <span>Assignee: <strong>{issue.assignedTo.name}</strong></span>}
                      {issue.dueDate && <span>Due: <strong>{new Date(issue.dueDate).toLocaleDateString()}</strong></span>}
                      {issue.verifiedBy?.name && <span>Verified by: <strong>{issue.verifiedBy.name}</strong></span>}
                    </div>
                    {issue.actionText && (
                      <p className="small text-muted mb-1">Resolution: {issue.actionText}</p>
                    )}
                    {issue.evidenceUrl && (
                      <EvidenceButton url={issue.evidenceUrl} className="btn btn-sm btn-outline-secondary btn-xs mb-2" />
                    )}
                    {Array.isArray(issue.history) && issue.history.length > 0 && (
                      <details className="small mt-1">
                        <summary className="text-muted" style={{ cursor: 'pointer' }}>
                          History ({issue.history.length})
                        </summary>
                        <ul className="mb-0 mt-1 ps-3 text-muted">
                          {issue.history.map((h, i) => (
                            <li key={i}>
                              <strong>{h.status}</strong> — {h.action}
                              {h.actorName ? ` (${h.actorName})` : ''}
                              {h.at ? ` · ${new Date(h.at).toLocaleString()}` : ''}
                              {h.note ? `: "${h.note}"` : ''}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))}
                {action.closedBy && (
                  <p className="small text-muted mb-0">
                    Closed by <strong>{action.closedBy.name}</strong> on {new Date(action.closedAt).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
