import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import api from '../../api/axios';
import Spinner from '../../components/Spinner';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../utils/errorMessage';

const uploadFile = async (file, onProgress) => {
  const fd = new FormData();
  fd.append('evidence', file);
  const { data } = await api.post('/uploads/evidence', fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (evt) => {
      if (evt.total && onProgress) {
        onProgress(Math.round((evt.loaded * 100) / evt.total));
      }
    },
  });
  return data.url;
};

const PRIORITY_BADGE = {
  CRITICAL: 'bg-danger',
  HIGH: 'bg-danger',
  MEDIUM: 'bg-warning text-dark',
  LOW: 'bg-secondary',
};

export default function CloseAction() {
  const { auditId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [action, setAction] = useState(null);
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState({});
  const [progress, setProgress] = useState({});
  const [evidenceUrls, setEvidenceUrls] = useState({});
  const [updatingKey, setUpdatingKey] = useState('');

  const { register, handleSubmit, getValues, formState: { isSubmitting } } = useForm();

  useEffect(() => {
    api.get(`/audits/${auditId}`)
      .then(({ data }) => {
        setAudit(data.audit);
        setAction(data.correctiveAction);
        if (!data.correctiveAction) {
          setError('No corrective action record found for this audit.');
        }
      })
      .catch((e) => setError(extractErrorMessage(e, 'Load failed')))
      .finally(() => setLoading(false));
  }, [auditId]);

  const handleUpload = async (key, file) => {
    if (!file) return;
    setUploading((u) => ({ ...u, [key]: true }));
    setProgress((p) => ({ ...p, [key]: 0 }));
    try {
      const url = await uploadFile(file, (pct) => setProgress((p) => ({ ...p, [key]: pct })));
      setEvidenceUrls((u) => ({ ...u, [key]: url }));
      toast('Evidence uploaded', 'success');
    } catch (err) {
      toast(extractErrorMessage(err, 'Upload failed. Please retry.'), 'error');
    } finally {
      setUploading((u) => ({ ...u, [key]: false }));
    }
  };

  const handleMarkProgress = async (issue, status = 'IN_PROGRESS') => {
    setUpdatingKey(issue.key);
    setError('');
    try {
      const actionText = (getValues(`action_${issue.key}`) || '').trim();
      const { data } = await api.patch(
        `/actions/${auditId}/issues/${encodeURIComponent(issue.key)}/progress`,
        {
          status,
          actionText: actionText || undefined,
          evidenceUrl: evidenceUrls[issue.key] || undefined,
        }
      );
      setAction(data.action);
      toast(`Issue marked ${status.replace('_', ' ')}`, 'info');
    } catch (err) {
      toast(extractErrorMessage(err, 'Failed to update status'), 'error');
    } finally {
      setUpdatingKey('');
    }
  };

  const handleSetPriority = async (issue, priority) => {
    setUpdatingKey(issue.key);
    try {
      const { data } = await api.patch(
        `/actions/${auditId}/issues/${encodeURIComponent(issue.key)}/assign`,
        { priority }
      );
      setAction(data.action);
      toast(`Priority updated to ${priority}`, 'info');
    } catch (err) {
      toast(extractErrorMessage(err, 'Failed to update priority'), 'error');
    } finally {
      setUpdatingKey('');
    }
  };

  const onSubmit = async (formData) => {
    try {
      setError('');
      const issues = action.issues
        .filter((i) => i.status !== 'CLOSED')
        .map((issue) => ({
          key: issue.key,
          actionText: (formData[`action_${issue.key}`] || issue.actionText || '').trim(),
          evidenceUrl: evidenceUrls[issue.key] || undefined,
        }));

      const blank = issues.find((i) => !i.actionText);
      if (blank) {
        const msg = 'Please describe the corrective action taken for every open issue.';
        setError(msg);
        toast(msg, 'error');
        return;
      }

      const { data } = await api.put(`/actions/${auditId}/close`, { issues });

      if (data.fullyResolved) {
        toast('All issues verified & resolved. Audit marked CLOSED.', 'success');
        navigate('/supervisor/actions');
      } else {
        toast('Issues updated. Some issues still open.', 'info');
        setAction(data.action);
      }
    } catch (e) {
      const msg = extractErrorMessage(e, 'Close failed');
      setError(msg);
      toast(msg, 'error');
    }
  };

  if (loading) return <Spinner />;
  if (!action) return <div className="alert alert-danger">{error || 'Action not found'}</div>;

  const openIssues = action.issues.filter((i) => i.status !== 'CLOSED');
  const closedIssues = action.issues.filter((i) => i.status === 'CLOSED');
  const isUploadingAny = Object.values(uploading).some(Boolean);

  return (
    <div className="container">
      <div className="row justify-content-center">
        <div className="col-lg-8">
          <div className="d-flex align-items-center gap-3 mb-4">
            <button className="btn btn-sm btn-outline-secondary" onClick={() => navigate(-1)}>← Back</button>
            <h3 className="fw-bold mb-0">Review & Close Corrective Action</h3>
          </div>

          {audit && (
            <div className="card border-danger border-2 mb-4">
              <div className="card-body d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                  <h5 className="fw-bold text-danger mb-0">{audit.ambulanceNumberPlate}</h5>
                  <span className="badge bg-dark me-2">{audit.ambulanceType}</span>
                  <span className="text-muted small">
                    Submitted: {audit.submittedAt ? new Date(audit.submittedAt).toLocaleString() : '—'}
                  </span>
                </div>
                <div className="text-end">
                  <div className="fw-bold fs-4 text-danger">{audit.complianceScore}%</div>
                  <div className="small text-muted">compliance</div>
                </div>
              </div>
            </div>
          )}

          {error && <div className="alert alert-danger">{error}</div>}

          <form onSubmit={handleSubmit(onSubmit)}>
            {openIssues.length > 0 && (
              <div className="card border-0 shadow-sm mb-4">
                <div className="card-header bg-white fw-bold d-flex justify-content-between">
                  <span>Pending Issues ({openIssues.length})</span>
                  <span className="badge bg-danger">{openIssues.length} remaining</span>
                </div>
                <div className="card-body">
                  {openIssues.map((issue) => (
                    <div key={issue.key} className="border-bottom pb-3 mb-3">
                      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                        <span className={`badge ${issue.status === 'IN_PROGRESS' ? 'bg-info text-dark' : issue.status === 'PENDING_VERIFICATION' ? 'bg-primary' : 'bg-warning text-dark'}`}>
                          {issue.status}
                        </span>
                        <span className={`badge ${PRIORITY_BADGE[issue.priority] || 'bg-secondary'}`}>
                          {issue.priority || 'MEDIUM'}
                        </span>
                        {issue.isOverdue && <span className="badge bg-dark">OVERDUE</span>}
                        <strong className="small">{issue.issueText}</strong>
                      </div>

                      <div className="d-flex flex-wrap align-items-center gap-2 mb-2 small">
                        <label className="text-muted mb-0">Priority:</label>
                        <select
                          className="form-select form-select-sm"
                          style={{ width: 130 }}
                          value={issue.priority || 'MEDIUM'}
                          disabled={updatingKey === issue.key}
                          onChange={(e) => handleSetPriority(issue, e.target.value)}
                        >
                          {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => (
                            <option key={p} value={p}>{p}</option>
                          ))}
                        </select>
                        {issue.assignedTo?.name && (
                          <span className="text-muted">Assigned: <strong>{issue.assignedTo.name}</strong></span>
                        )}
                        {issue.dueDate && (
                          <span className="text-muted">Due: <strong>{new Date(issue.dueDate).toLocaleDateString()}</strong></span>
                        )}
                      </div>

                      <div className="mb-2">
                        <label className="form-label small fw-semibold">
                          Corrective Action / Resolution <span className="text-danger">*</span>
                        </label>
                        <textarea
                          className="form-control form-control-sm"
                          rows={2}
                          defaultValue={issue.actionText || ''}
                          placeholder="Describe action taken…"
                          {...register(`action_${issue.key}`)}
                        />
                      </div>

                      <div className="mb-2">
                        <label className="form-label small fw-semibold">Evidence Photo (optional)</label>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="form-control form-control-sm"
                          onChange={(e) => handleUpload(issue.key, e.target.files?.[0])}
                          disabled={uploading[issue.key]}
                        />
                        {uploading[issue.key] && (
                          <div className="form-text">Uploading… {progress[issue.key] || 0}%</div>
                        )}
                        {(evidenceUrls[issue.key] || issue.evidenceUrl) && !uploading[issue.key] && (
                          <div className="form-text text-success">✓ Evidence attached</div>
                        )}
                      </div>

                      <div className="d-flex gap-2 flex-wrap mb-2">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary"
                          disabled={updatingKey === issue.key || issue.status === 'IN_PROGRESS'}
                          onClick={() => handleMarkProgress(issue, 'IN_PROGRESS')}
                        >
                          Mark In Progress
                        </button>
                      </div>

                      {Array.isArray(issue.history) && issue.history.length > 0 && (
                        <details className="small">
                          <summary className="text-muted" style={{ cursor: 'pointer' }}>
                            History ({issue.history.length})
                          </summary>
                          <ul className="mb-0 mt-1 ps-3 text-muted">
                            {issue.history.map((h, i) => (
                              <li key={i}>
                                <strong>{h.status}</strong> — {h.action}
                                {h.actorName ? ` (${h.actorName})` : ''}
                                {h.at ? ` · ${new Date(h.at).toLocaleString()}` : ''}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {closedIssues.length > 0 && (
              <div className="card border-0 shadow-sm mb-4">
                <div className="card-header bg-white fw-bold text-success">
                  Verified & Resolved Issues ({closedIssues.length})
                </div>
                <div className="card-body">
                  {closedIssues.map((issue) => (
                    <div key={issue.key} className="border-bottom pb-2 mb-2">
                      <div className="d-flex flex-wrap gap-2">
                        <span className="badge bg-success">CLOSED</span>
                        <span className="small fw-semibold">{issue.issueText}</span>
                        {issue.actionText && <span className="small text-muted">— {issue.actionText}</span>}
                      </div>
                      {issue.verifiedBy?.name && (
                        <div className="small text-muted mt-1">
                          Verified by {issue.verifiedBy.name}
                          {issue.verifiedAt ? ` on ${new Date(issue.verifiedAt).toLocaleString()}` : ''}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {openIssues.length > 0 && (
              <button type="submit" className="btn btn-warning fw-semibold px-5" disabled={isSubmitting || isUploadingAny}>
                {(isSubmitting || isUploadingAny) && <span className="spinner-border spinner-border-sm me-2" />}
                {isUploadingAny ? 'Waiting for upload…' : 'Verify & Close Issues'}
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
