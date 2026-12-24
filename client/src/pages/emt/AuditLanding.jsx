/**
 * /audit/:numberPlate  — the URL encoded into every printed QR code.
 *
 * When an EMT scans a QR code this page:
 *  1. Reads numberPlate from URL params and t= from query string.
 *  2. Calls the public resolve API to validate the token.
 *  3. Displays ambulance info + template summary.
 *  4. "Start Audit" navigates to the fill page (token already in URL).
 *
 * If the user is not logged in they are redirected to /login with a
 * returnTo param so they come back here after authenticating.
 */
import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../api/axios';
import Spinner from '../../components/Spinner';
import Icon from '../../components/Icon';

export default function AuditLanding() {
  const { numberPlate } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t');
  const { user } = useAuth();

  const [data, setData] = useState(null);       // { ambulance, template }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const params = token ? { t: token } : {};
    api.get(`/audit/resolve/${encodeURIComponent(numberPlate)}`, { params, signal: controller.signal })
      .then(({ data: res }) => setData(res))
      .catch((e) => {
        if (e.code === 'ERR_CANCELED') return;
        setError(e.response?.data?.message || 'Ambulance not found or QR code invalid.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [numberPlate, token, user]);

  if (!user) return null;
  if (loading) return <Spinner text="Validating ambulance…" />;

  if (error) {
    return (
      <div className="audit-section-card empty-state anim-fade-up" style={{ maxWidth: 520, margin: '2rem auto' }}>
        <div className="empty-icon"><Icon name="alert" size={34} /></div>
        <h3 className="mt-2">Unable to Open Ambulance</h3>
        <p className="text-muted">{error}</p>
        <p className="small text-muted">
          If you scanned a sticker, it may have been rotated by an administrator, or the ambulance may be inactive.
        </p>
        <Link to="/scan" className="btn-hero mt-2">
          <Icon name="arrowLeft" size={15} /> Back to Scan / Manual Entry
        </Link>
      </div>
    );
  }

  const { ambulance, template } = data;
  const yesnoCount = template.questions.filter((q) => q.type === 'YESNO').length;
  const requiredCount = template.questions.filter((q) => q.required).length;

  const fillUrl = token
    ? `/audit/${encodeURIComponent(numberPlate)}/fill?t=${token}`
    : `/audit/${encodeURIComponent(numberPlate)}/fill`;

  return (
    <div className="row justify-content-center audit-landing-wrap">
      <div className="col-12 col-md-8 col-lg-5 px-0">

        {/* Ambulance card */}
        <div className="audit-hero anim-fade-up">
          <div className="audit-hero-icon">
            <Icon name="ambulance" size={34} strokeWidth={1.7} />
          </div>
          <div className="section-label" style={{ marginBottom: '.25rem' }}>Ambulance</div>
          <h2 className="audit-plate mb-2" style={{ fontSize: '1.4rem' }}>{ambulance.numberPlate}</h2>
          <div className="d-flex justify-content-center flex-wrap gap-2 mb-3">
            <span className="badge bg-dark">{ambulance.type}</span>
            {ambulance.station && (
              <span className="badge bg-light text-dark border d-inline-flex align-items-center gap-1">
                <Icon name="pin" size={12} /> {ambulance.station}
              </span>
            )}
            <span className={`badge ${ambulance.isActive ? 'bg-success' : 'bg-danger'}`}>
              {ambulance.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
          <p className="text-muted small mb-0">
            QR last rotated: {ambulance.lastQrRotatedAt
              ? new Date(ambulance.lastQrRotatedAt).toLocaleDateString()
              : 'N/A'}
          </p>
        </div>

        {/* Checklist summary */}
        <div className="audit-section-card anim-fade-up anim-delay-1">
          <div className="audit-section-title">
            <Icon name="clipboard" size={17} /> {template.name}
          </div>
          <div className="row g-2 text-center">
            {[
              { label: 'Questions', value: template.questions.length, color: 'var(--primary)' },
              { label: 'Required', value: requiredCount, color: 'var(--danger)' },
              { label: 'Yes/No', value: yesnoCount, color: 'var(--warning)' },
            ].map((s) => (
              <div key={s.label} className="col-4">
                <div className="audit-stat-tile">
                  <div className="audit-stat-tile-value" style={{ color: s.color }}>{s.value}</div>
                  <div className="audit-stat-tile-label">{s.label}</div>
                </div>
              </div>
            ))}
          </div>
          <p className="text-muted small mt-3 mb-0">
            Template version {template.version}
          </p>
        </div>

        {/* Role & active status check — only EMT can submit on active ambulances */}
        {!ambulance.isActive ? (
          <div className="alert alert-warning text-center">
            This ambulance is currently <strong>inactive</strong>. Audits cannot be submitted until an administrator reactivates it.
          </div>
        ) : user.role !== 'EMT' ? (
          <div className="alert alert-info text-center">
            <strong>{user.role}</strong> — view only. Only EMT users can submit audits.
          </div>
        ) : (
          <Link
            to={fillUrl}
            className="btn-hero w-100 py-3 fw-bold"
            style={{ fontSize: '1rem', borderRadius: 14 }}
          >
            Start Audit <Icon name="arrowRight" size={18} />
          </Link>
        )}

        <div className="text-center mt-3">
          <Link to="/audits" className="audit-log-empty-link small">View Audit Log</Link>
        </div>
      </div>
    </div>
  );
}
