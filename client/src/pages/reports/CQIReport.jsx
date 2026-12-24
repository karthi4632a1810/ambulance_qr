import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/axios';
import Spinner from '../../components/Spinner';
import Icon from '../../components/Icon';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../utils/errorMessage';

const STATUS_COLOR = { SUBMITTED: 'info', NEED_ACTION: 'warning', CLOSED: 'success' };

function StatCard({ label, value, sub, color = 'primary', icon }) {
  return (
    <div className="col-6 col-md-3">
      <div className="report-stat h-100">
        <div
          style={{
            width: 38, height: 38, borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: `var(--bs-${color}-bg-subtle, #eef5ff)`, color: `var(--bs-${color}-text-emphasis, #1d5fd6)`,
            marginBottom: '.65rem',
          }}
        >
          <Icon name={icon} size={18} />
        </div>
        <div className={`fw-bold text-${color}`} style={{ fontFamily: 'var(--font-display)', fontSize: '1.65rem', letterSpacing: '-.03em', lineHeight: 1.1 }}>
          {value}
        </div>
        <div className="small fw-semibold mt-1">{label}</div>
        {sub && <div className="text-muted" style={{ fontSize: '0.72rem' }}>{sub}</div>}
      </div>
    </div>
  );
}

function ScoreBar({ score }) {
  const color = score >= 80 ? 'success' : score >= 50 ? 'warning' : 'danger';
  return (
    <div className="d-flex align-items-center gap-2">
      <div className="progress flex-grow-1" style={{ height: 8, minWidth: 60 }}>
        <div className={`progress-bar bg-${color}`} style={{ width: `${score}%` }} />
      </div>
      <span className={`small fw-semibold text-${color}`}>{score}%</span>
    </div>
  );
}

export default function CQIReport() {
  const toast = useToast();
  const [filters, setFilters] = useState({
    from: '',
    to: '',
    numberPlate: '',
    ambulanceType: '',
    category: '',
    status: '',
  });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState('');
  const [error, setError] = useState('');

  const buildFilterObj = useCallback((overridePage = page) => {
    const params = { page: overridePage, limit: 100 };
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
    if (filters.numberPlate) params.numberPlate = filters.numberPlate.trim();
    if (filters.ambulanceType) params.ambulanceType = filters.ambulanceType;
    if (filters.category) params.category = filters.category.trim();
    if (filters.status) params.status = filters.status;
    return params;
  }, [filters, page]);

  const fetchReport = useCallback((overridePage = page) => {
    if (filters.from && filters.to && filters.from > filters.to) {
      setError('From date cannot be after To date.');
      return;
    }
    setLoading(true);
    setError('');
    api.get('/reports/cqi', { params: buildFilterObj(overridePage) })
      .then(({ data: res }) => setData({
        ...res,
        summary: Array.isArray(res?.summary) ? res.summary : [],
        categoryBreakdown: Array.isArray(res?.categoryBreakdown) ? res.categoryBreakdown : [],
        repeatedIssues: Array.isArray(res?.repeatedIssues) ? res.repeatedIssues : [],
        audits: Array.isArray(res?.audits) ? res.audits : [],
      }))
      .catch((e) => setError(extractErrorMessage(e, 'Failed to load report')))
      .finally(() => setLoading(false));
  }, [buildFilterObj, filters.from, filters.to, page]);

  useEffect(() => { fetchReport(page); }, [page]);

  const downloadFile = async (format) => {
    const ext = format === 'excel' ? 'xlsx' : 'pdf';
    setExporting(format);
    try {
      const { page: _p, limit: _l, ...exportParams } = buildFilterObj(1);
      const response = await api.get(`/reports/cqi/${format}`, {
        params: exportParams,
        responseType: 'blob',
      });
      const blobUrl = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `cqi-report.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    } catch (e) {
      let msg = `Failed to export ${format.toUpperCase()} report`;
      if (e.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await e.response.data.text());
          if (parsed?.message) msg = parsed.message;
        } catch { /* ignore */ }
      } else {
        msg = extractErrorMessage(e, msg);
      }
      toast(msg, 'error');
    } finally {
      setExporting('');
    }
  };

  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));

  const stats = data?.stats || null;
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / 100));

  return (
    <div className="page-shell">
      <div className="page-banner anim-fade-up">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <p className="section-label mb-1" style={{ color: '#8fe6dd' }}>Analytics</p>
            <h2>CQI Report</h2>
            <p style={{ fontSize: '.9rem' }}>
              Continuous Quality Improvement Dashboard {data?.timezone ? `· ${data.timezone}` : ''}
            </p>
          </div>
          <div className="banner-actions">
            <button className="banner-btn" onClick={() => downloadFile('excel')} disabled={Boolean(exporting)}>
              <Icon name="download" size={15} /> {exporting === 'excel' ? 'Exporting…' : 'Excel'}
            </button>
            <button className="banner-btn" onClick={() => downloadFile('pdf')} disabled={Boolean(exporting)}>
              <Icon name="file" size={15} /> {exporting === 'pdf' ? 'Exporting…' : 'PDF'}
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="audit-section-card">
        <div>
          <div className="row g-2 align-items-end">
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold mb-1">From Date</label>
              <input type="date" className="form-control form-control-sm" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold mb-1">To Date</label>
              <input type="date" className="form-control form-control-sm" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold mb-1">Plate</label>
              <input type="text" className="form-control form-control-sm text-uppercase" value={filters.numberPlate} onChange={(e) => setFilter('numberPlate', e.target.value)} placeholder="All" />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold mb-1">Type</label>
              <select className="form-select form-select-sm" value={filters.ambulanceType} onChange={(e) => setFilter('ambulanceType', e.target.value)}>
                <option value="">All</option>
                <option value="BLS">BLS</option>
                <option value="ALS">ALS</option>
                <option value="TRANSPORT">TRANSPORT</option>
              </select>
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold mb-1">Category</label>
              <input type="text" className="form-control form-control-sm" value={filters.category} onChange={(e) => setFilter('category', e.target.value)} placeholder="All" />
            </div>
            <div className="col-4 col-md-1">
              <label className="form-label small fw-semibold mb-1">Status</label>
              <select className="form-select form-select-sm" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
                <option value="">All</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="NEED_ACTION">Need Action</option>
                <option value="CLOSED">Closed</option>
              </select>
            </div>
            <div className="col-2 col-md-1">
              <button
                className="btn btn-danger btn-sm w-100"
                onClick={() => { setPage(1); fetchReport(1); }}
                disabled={loading}
              >
                {loading ? <span className="spinner-border spinner-border-sm" /> : 'Go'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {stats && (
        <div className="row g-3 mb-4">
          <StatCard icon="clipboard" label="Total Audits" value={stats.totalAudits} sub={`${stats.failedItems} failed items`} color="primary" />
          <StatCard icon="activity" label="Avg Compliance" value={`${stats.avgScore}%`} color={stats.avgScore >= 80 ? 'success' : stats.avgScore >= 50 ? 'warning' : 'danger'} sub="weighted across audits" />
          <StatCard icon="alert" label="Pending / Overdue" value={`${data.actionSummary?.open ?? 0} / ${data.actionSummary?.overdue ?? 0}`} color="warning" sub="open / overdue actions" />
          <StatCard icon="check" label="Closed Audits" value={stats.closed} color="success" sub={`${stats.submitted} clean submits`} />
        </div>
      )}

      {loading && <Spinner text="Generating report…" />}

      {data && !loading && (
        <>
          <h5 className="fw-bold mb-3">Fleet Summary</h5>
          <div className="table-responsive audit-log-panel mb-4">
            <table className="table align-middle mb-0">
              <thead className="table-dark">
                <tr>
                  <th>Number Plate</th>
                  <th>Type</th>
                  <th>Total Audits</th>
                  <th>Avg Compliance</th>
                  <th>Submitted</th>
                  <th>Need Action</th>
                  <th>Closed</th>
                </tr>
              </thead>
              <tbody>
                {data.summary.length === 0 ? (
                  <tr><td colSpan={7} className="text-center text-muted py-4">No data for selected filters</td></tr>
                ) : data.summary.map((s) => (
                  <tr key={s.numberPlate}>
                    <td className="fw-bold">{s.numberPlate}</td>
                    <td><span className="badge bg-dark">{s.type}</span></td>
                    <td className="text-center">{s.totalAudits}</td>
                    <td style={{ minWidth: 160 }}><ScoreBar score={s.avgScore} /></td>
                    <td className="text-center">{s.submitted || 0}</td>
                    <td className="text-center">
                      {s.needAction > 0 ? <span className="badge bg-warning text-dark">{s.needAction}</span> : <span className="text-muted">0</span>}
                    </td>
                    <td className="text-center">
                      {s.closed > 0 ? <span className="badge bg-success">{s.closed}</span> : <span className="text-muted">0</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(data.categoryBreakdown.length > 0 || data.repeatedIssues.length > 0) && (
            <div className="row g-4 mb-4">
              {data.categoryBreakdown.length > 0 && (
                <div className="col-lg-6">
                  <h6 className="fw-bold mb-2">Category-Wise Compliance</h6>
                  <div className="table-responsive audit-log-panel">
                    <table className="table table-sm mb-0">
                      <thead className="table-light">
                        <tr><th>Category</th><th>Checks</th><th>Failed</th><th>Compliance</th></tr>
                      </thead>
                      <tbody>
                        {data.categoryBreakdown.map((c) => (
                          <tr key={c.category}>
                            <td className="fw-semibold">{c.category}</td>
                            <td>{c.total}</td>
                            <td>{c.nonCompliant}</td>
                            <td style={{ minWidth: 120 }}><ScoreBar score={c.complianceScore} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {data.repeatedIssues.length > 0 && (
                <div className="col-lg-6">
                  <h6 className="fw-bold mb-2">Top Repeated Failed Items</h6>
                  <div className="table-responsive audit-log-panel">
                    <table className="table table-sm mb-0">
                      <thead className="table-light">
                        <tr><th>Item</th><th>Category</th><th>Failures</th></tr>
                      </thead>
                      <tbody>
                        {data.repeatedIssues.map((i) => (
                          <tr key={i.key}>
                            <td className="small">{i.label}</td>
                            <td className="small text-muted">{i.category}</td>
                            <td className="text-center"><span className="badge bg-danger">{i.count}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="fw-bold mb-0">Audit Records</h5>
            <span className="badge bg-secondary">{data.total ?? data.audits.length} records</span>
          </div>
          <div className="table-responsive audit-log-panel">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Date</th><th>Plate</th><th>Type</th><th>EMT</th>
                  <th>Compliance</th><th>NC</th><th>Status</th><th></th>
                </tr>
              </thead>
              <tbody>
                {data.audits.map((a) => (
                  <tr key={a._id}>
                    <td className="small text-muted text-nowrap">
                      {a.submittedAt ? new Date(a.submittedAt).toLocaleString() : '—'}
                    </td>
                    <td className="fw-semibold">{a.ambulanceNumberPlate}</td>
                    <td><span className="badge bg-dark">{a.ambulanceType}</span></td>
                    <td className="small">{a.emtUserId?.name || '—'}</td>
                    <td style={{ minWidth: 120 }}><ScoreBar score={a.complianceScore} /></td>
                    <td className="text-center">
                      {a.nonComplianceCount > 0 ? <span className="badge bg-danger">{a.nonComplianceCount}</span> : '—'}
                    </td>
                    <td>
                      <span className={`badge bg-${STATUS_COLOR[a.status] || 'secondary'} ${a.status === 'CLOSED' ? 'text-white' : 'text-dark'}`}>
                        {a.status}
                      </span>
                    </td>
                    <td>
                      <Link to={`/audits/${a._id}`} className="btn btn-xs btn-outline-secondary btn-sm small py-0 px-2">
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="d-flex justify-content-between align-items-center mt-3">
              <span className="small text-muted">Page {page} of {totalPages}</span>
              <div className="d-flex gap-2">
                <button className="btn btn-sm btn-outline-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <button className="btn btn-sm btn-outline-secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
