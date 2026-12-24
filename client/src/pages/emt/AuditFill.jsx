import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import api from '../../api/axios';
import Spinner from '../../components/Spinner';
import LocationAutocomplete from '../../components/LocationAutocomplete';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { extractErrorMessage } from '../../utils/errorMessage';
import Icon from '../../components/Icon';

const generateIdempotencyKey = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `audit-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

/* ── file upload helper with progress reporting ───────────────────────────── */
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

/* ── Evidence upload sub-component with preview, progress & remove/retry ──── */
function EvidenceField({ label, required = false, value, onChange, onUploadingChange }) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploadError, setUploadError] = useState('');
  const lastFileRef = useRef(null);

  // Load authenticated thumbnail preview when an existing /uploads/... URL is restored
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!value || !value.startsWith('/uploads/')) {
      setPreviewUrl('');
      return undefined;
    }
    const filename = value.slice('/uploads/'.length);
    api.get(`/uploads/${encodeURIComponent(filename)}`, { responseType: 'blob' })
      .then((res) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(res.data);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (active) setPreviewUrl('');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [value]);

  const doUpload = async (file, inputEl) => {
    if (!file) return;
    lastFileRef.current = file;
    setUploadError('');
    setProgress(0);
    setUploading(true);
    onUploadingChange?.(1);
    try {
      const url = await uploadFile(file, setProgress);
      onChange(url);
      toast('Evidence photo uploaded', 'success');
    } catch (err) {
      const msg = extractErrorMessage(err, 'Upload failed. Please retry.');
      setUploadError(msg);
      toast(msg, 'error');
      if (inputEl) inputEl.value = '';
    } finally {
      setUploading(false);
      onUploadingChange?.(-1);
    }
  };

  return (
    <div className="mt-2 p-2 bg-danger bg-opacity-10 rounded border border-danger border-opacity-25">
      <label className="form-label text-danger small fw-semibold mb-1">
        {required && <span className="me-1">*</span>}
        {label}
      </label>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="form-control form-control-sm"
        onChange={(e) => doUpload(e.target.files?.[0], e.target)}
        disabled={uploading}
      />
      <div className="form-text text-muted">Max 5 MB · JPG, PNG, WEBP</div>

      {uploading && (
        <div className="mt-2">
          <div className="progress" style={{ height: 6 }}>
            <div
              className="progress-bar progress-bar-striped progress-bar-animated bg-danger"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="form-text text-muted mt-1">Uploading… {progress}%</div>
        </div>
      )}

      {uploadError && !uploading && (
        <div className="d-flex align-items-center gap-2 mt-2">
          <span className="small text-danger">{uploadError}</span>
          {lastFileRef.current && (
            <button
              type="button"
              className="btn btn-sm btn-outline-danger py-0 px-2"
              onClick={() => doUpload(lastFileRef.current)}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {value && !uploading && (
        <div className="d-flex align-items-center gap-2 mt-2 flex-wrap">
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Evidence preview"
              className="rounded border"
              style={{ width: 64, height: 64, objectFit: 'cover' }}
            />
          )}
          <span className="form-text text-success fw-semibold m-0">✅ Evidence uploaded</span>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-0 px-2"
            onClick={() => {
              onChange('');
              setPreviewUrl('');
              lastFileRef.current = null;
            }}
          >
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Question renderer ────────────────────────────────────────────────────── */
function QuestionField({ q, register, control, setValue, index, onUploadingChange }) {
  const responseValue = useWatch({ control, name: `resp_${q.key}` });
  const evidenceValue = useWatch({ control, name: `ev_${q.key}` });

  const showEvidence =
    q.type === 'YESNO' && q.requiresEvidenceIfNo && responseValue === 'NO';

  const isAnswered = q.type === 'PHOTO'
    ? Boolean(evidenceValue)
    : responseValue !== undefined && responseValue !== '' && responseValue !== null;
  const isNonCompliant = q.type === 'YESNO' && responseValue === 'NO';

  return (
    <div className={`card mb-3 border-0 ${isNonCompliant ? 'bg-danger bg-opacity-10 border-start border-danger border-3' : 'bg-light'}`}>
      <div className="card-body py-3">
        <div className="d-flex justify-content-between align-items-start mb-2 gap-2">
          <div>
            <p className="fw-semibold mb-0 small">
              <span className="text-muted me-2">#{index + 1}</span>
              {q.required && <span className="text-danger me-1">*</span>}
              {q.label}
            </p>
            {q.category && q.category !== 'General' && (
              <span className="badge bg-white text-secondary border mt-1" style={{ fontSize: '.65rem' }}>
                {q.category}
              </span>
            )}
          </div>
          {isAnswered && (
            <span className="badge bg-success bg-opacity-75 ms-2 flex-shrink-0">✓</span>
          )}
        </div>

        {q.type === 'YESNO' && (
          <div className="btn-group audit-yesno-group w-100" role="group" aria-label={q.label}>
            {[
              { val: 'YES', label: '✓ YES', active: 'btn-success' },
              { val: 'NO', label: '✗ NO', active: 'btn-danger' },
              { val: 'NA', label: '— N/A', active: 'btn-secondary' },
            ].map((opt) => (
              <label
                key={opt.val}
                className={`btn btn-sm px-3 ${
                  responseValue === opt.val ? opt.active : 'btn-outline-secondary'
                }`}
              >
                <input
                  type="radio"
                  className="btn-check"
                  value={opt.val}
                  {...register(`resp_${q.key}`)}
                />
                {opt.label}
              </label>
            ))}
          </div>
        )}

        {q.type === 'TEXT' && (
          <input type="text" className="form-control" maxLength={2000} placeholder="Enter text…" {...register(`resp_${q.key}`)} />
        )}

        {q.type === 'NUMBER' && (
          <input type="number" step="any" className="form-control" style={{ maxWidth: 160 }} {...register(`resp_${q.key}`)} />
        )}

        {q.type === 'DATE' && (
          <input type="date" className="form-control" style={{ maxWidth: 200 }} {...register(`resp_${q.key}`)} />
        )}

        {q.type === 'DROPDOWN' && (
          <select className="form-select" style={{ maxWidth: 280 }} {...register(`resp_${q.key}`)}>
            <option value="">— select —</option>
            {q.options?.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}

        {q.type === 'PHOTO' && (
          <EvidenceField
            label={q.required ? 'Photo evidence (required)' : 'Photo evidence (optional)'}
            required={q.required}
            value={evidenceValue}
            onChange={(url) => setValue(`ev_${q.key}`, url)}
            onUploadingChange={onUploadingChange}
          />
        )}

        {showEvidence && (
          <EvidenceField
            label="Evidence photo required for NO answer"
            required
            value={evidenceValue}
            onChange={(url) => setValue(`ev_${q.key}`, url)}
            onUploadingChange={onUploadingChange}
          />
        )}
      </div>
    </div>
  );
}

/* ── Progress bar ─────────────────────────────────────────────────────────── */
function ProgressBar({ answered, total }) {
  const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
  const color = pct === 100 ? 'success' : pct >= 50 ? 'warning' : 'danger';
  return (
    <div>
      <div className="d-flex justify-content-between small text-muted mb-1">
        <span>{answered} / {total} required answered</span>
        <span>{pct}%</span>
      </div>
      <div className="progress" style={{ height: 6 }}>
        <div
          className={`progress-bar bg-${color}`}
          style={{ width: `${pct}%`, transition: 'width 0.3s ease' }}
        />
      </div>
    </div>
  );
}

/* ── Main page ────────────────────────────────────────────────────────────── */
export default function AuditFill() {
  const { numberPlate } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t');
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();

  const [resolveData, setResolveData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [error, setError] = useState('');
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [geo, setGeo] = useState(null);
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const [fromPlaceId, setFromPlaceId] = useState(null);
  const [toPlaceId, setToPlaceId] = useState(null);
  const [fromCoords, setFromCoords] = useState(null);
  const [toCoords, setToCoords] = useState(null);
  const [routeMetrics, setRouteMetrics] = useState(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsNotice, setMetricsNotice] = useState('');
  const autoLocatedRef = useRef(false);
  const idempotencyKeyRef = useRef(generateIdempotencyKey());

  const draftKey = useMemo(
    () => (user?._id ? `auditDraft:${user._id}:${(numberPlate || '').toUpperCase()}` : null),
    [user?._id, numberPlate]
  );

  const handleUploadingChange = (delta) =>
    setUploadingCount((c) => Math.max(0, c + delta));

  const { register, handleSubmit, control, setValue, watch, reset, getValues } = useForm();
  const fromValue = watch('from') || '';
  const toValue = watch('to') || '';
  const patientIdValue = watch('patientId') || '';

  const fetchCurrentLocation = useCallback((silent = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      if (!silent) setGeoMessage('Geolocation is not supported on this device.');
      return;
    }
    setLocating(true);
    setGeoMessage('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        };
        setGeo(coords);
        const fallbackCoords = `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`;
        try {
          const { data } = await api.get('/maps/reverse-geocode', {
            params: { lat: coords.latitude, lng: coords.longitude },
          });
          setValue('from', data.address || fallbackCoords, { shouldDirty: true });
          setFromPlaceId(data.placeId || null);
          setFromCoords(coords);
          setGeoMessage(`GPS captured (${fallbackCoords})`);
        } catch (err) {
          setValue('from', fallbackCoords, { shouldDirty: true });
          setFromPlaceId(null);
          setFromCoords(coords);
          const apiMsg = err.response?.data?.message;
          setGeoMessage(
            apiMsg
              ? `GPS captured (${fallbackCoords}). ${apiMsg}`
              : `GPS captured (${fallbackCoords}).`
          );
        } finally {
          setLocating(false);
        }
      },
      (geoErr) => {
        setLocating(false);
        if (!silent) {
          const msg =
            geoErr.code === 1
              ? 'Location permission denied. Allow location access or enter origin manually.'
              : 'Could not fetch current location. Please enter origin manually.';
          setGeoMessage(msg);
          toast(msg, 'warning');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, [setValue, toast]);

  useEffect(() => {
    const controller = new AbortController();
    const params = token ? { t: token } : {};
    api.get(`/audit/resolve/${encodeURIComponent(numberPlate)}`, { params, signal: controller.signal })
      .then(({ data }) => {
        setResolveData(data);
        // Restore saved local draft (excluding patientId for privacy)
        if (draftKey) {
          try {
            const raw = localStorage.getItem(draftKey);
            if (raw) {
              const saved = JSON.parse(raw);
              if (saved?.templateId === data.template._id && saved?.values) {
                reset({ ...saved.values, patientId: getValues('patientId') || '' });
                if (saved.idempotencyKey) idempotencyKeyRef.current = saved.idempotencyKey;
                setRestoredDraft(true);
              }
            }
          } catch { /* ignore corrupt draft */ }
        }
      })
      .catch((e) => {
        if (e.code === 'ERR_CANCELED') return;
        setError(extractErrorMessage(e, 'Invalid QR code.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [numberPlate, token, draftKey, reset, getValues]);

  // Auto-fetch current GPS location once checklist loads if origin isn't already populated
  useEffect(() => {
    if (!resolveData || autoLocatedRef.current) return;
    autoLocatedRef.current = true;
    if (!fromValue.trim()) {
      fetchCurrentLocation(true);
    }
  }, [resolveData, fromValue, fetchCurrentLocation]);

  // Auto-calculate Geoapify driving distance & travel time whenever both From and To are set
  useEffect(() => {
    const origin = fromValue.trim();
    const dest = toValue.trim();
    if (origin.length < 3 || dest.length < 3) {
      setRouteMetrics(null);
      setMetricsNotice('');
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setMetricsLoading(true);
      setMetricsNotice('');
      try {
        const { data } = await api.post(
          '/maps/distance',
          {
            origin,
            destination: dest,
            originPlaceId: fromPlaceId,
            destinationPlaceId: toPlaceId,
            originCoords: fromCoords,
            destinationCoords: toCoords,
          },
          { signal: controller.signal }
        );
        setRouteMetrics({
          distanceKm: data.distanceKm,
          distanceText: data.distanceText,
          durationMinutes: data.durationMinutes,
          durationText: data.durationText,
        });
      } catch (err) {
        if (err.code === 'ERR_CANCELED') return;
        setRouteMetrics(null);
        setMetricsNotice(err.response?.data?.message || '');
      } finally {
        if (!controller.signal.aborted) setMetricsLoading(false);
      }
    }, 500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fromValue, toValue, fromPlaceId, toPlaceId, fromCoords, toCoords]);

  // Persist non-PHI draft answers locally so network/refresh errors don't lose work
  const allValues = watch();
  useEffect(() => {
    if (!resolveData || !draftKey) return;
    const { patientId: _omitPatientId, ...safeValues } = allValues || {};
    if (Object.keys(safeValues).length === 0) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            templateId: resolveData.template._id,
            idempotencyKey: idempotencyKeyRef.current,
            values: safeValues,
            savedAt: Date.now(),
          })
        );
      } catch { /* ignore quota */ }
    }, 500);
    return () => clearTimeout(timer);
  }, [allValues, resolveData, draftKey]);

  const answeredCount = useMemo(() => {
    if (!resolveData) return 0;
    return resolveData.template.questions
      .filter((q) => q.required)
      .filter((q) => {
        if (q.type === 'PHOTO') return Boolean(allValues[`ev_${q.key}`]);
        const v = allValues[`resp_${q.key}`];
        return v !== undefined && v !== '' && v !== null;
      }).length;
  }, [allValues, resolveData]);

  const requiredTotal = resolveData?.template.questions.filter((q) => q.required).length ?? 0;

  const clearDraft = () => {
    if (draftKey) {
      try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
    }
    setRestoredDraft(false);
  };

  const handleCancel = () => {
    if (answeredCount > 0) {
      if (!window.confirm('You have answered questions. Cancel and discard this draft?')) return;
    }
    clearDraft();
    navigate(-1);
  };

  const onSubmit = async (formData) => {
    if (submitting || uploadingCount > 0) return;
    setSubmitting(true);
    setError('');
    try {
      const { template, ambulance } = resolveData;

      // Client pre-check (backend still enforces all rules authoritatively)
      for (const q of template.questions) {
        const val = formData[`resp_${q.key}`];
        const ev = formData[`ev_${q.key}`];
        if (q.type === 'PHOTO' && q.required && !ev) {
          throw new Error(`Photo required for: "${q.label}"`);
        }
        if (q.type === 'YESNO' && val === 'NO' && q.requiresEvidenceIfNo && !ev) {
          throw new Error(`Evidence photo required for NO answer on: "${q.label}"`);
        }
      }

      const responses = template.questions.map((q) => {
        const ev = formData[`ev_${q.key}`] || null;
        return {
          key: q.key,
          value: formData[`resp_${q.key}`] ?? null,
          evidenceUrl: ev,
          evidenceUrls: ev ? [ev] : [],
        };
      });

      const { data } = await api.post(
        '/audits',
        {
          ambulanceNumberPlate: ambulance.numberPlate,
          templateId: template._id,
          idempotencyKey: idempotencyKeyRef.current,
          tripMeta: {
            patientId: formData.patientId || '',
            tripType: formData.tripType || 'EMERGENCY',
            from: formData.from || '',
            to: formData.to || '',
            fromPlaceId: fromPlaceId || null,
            toPlaceId: toPlaceId || null,
            distanceKm: routeMetrics?.distanceKm ?? null,
            distanceText: routeMetrics?.distanceText ?? null,
            durationMinutes: routeMetrics?.durationMinutes ?? null,
            durationText: routeMetrics?.durationText ?? null,
          },
          geo: geo || null,
          responses,
        },
        { headers: { 'Idempotency-Key': idempotencyKeyRef.current } }
      );

      clearDraft();
      toast(
        data.deduplicated
          ? 'Audit was already submitted (duplicate prevented).'
          : 'Audit submitted successfully!',
        'success'
      );
      // Keep the EMT signed in for their shift; explicit Sign Out remains available
      navigate('/audit-success', { state: { audit: data.audit }, replace: true });
    } catch (e) {
      const msg = extractErrorMessage(e, e.message || 'Submission failed');
      setError(msg);
      toast(msg, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner text="Loading checklist…" />;
  if (error && !resolveData) {
    return (
      <div className="container">
        <div className="alert alert-danger mt-4">
          <strong>❌ {error}</strong>
          <div className="mt-2">
            <button className="btn btn-sm btn-outline-danger" onClick={() => navigate('/scan')}>
              ← Back to Scan
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { ambulance, template } = resolveData;
  const sorted = [...template.questions].sort((a, b) => a.order - b.order);

  return (
    <div className="container audit-fill-wrap px-2 px-md-3">
      <div className="row justify-content-center">
        <div className="col-12 col-lg-8">

          {/* ── Sticky ambulance + progress banner ── */}
          <div className="audit-sticky-header audit-fill-sticky">
            <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-1">
              <div className="d-flex align-items-center gap-2 flex-wrap">
                <span className="plate-badge" style={{ fontSize: '.84rem', padding: '.3rem .7rem' }}>{ambulance.numberPlate}</span>
                <span className="badge bg-dark">{ambulance.type}</span>
                {ambulance.station && (
                  <span className="text-muted small d-inline-flex align-items-center gap-1">
                    <Icon name="pin" size={12} /> {ambulance.station}
                  </span>
                )}
              </div>
              <span className="text-muted small">{template.name} v{template.version}</span>
            </div>
            <ProgressBar answered={answeredCount} total={requiredTotal} />
          </div>

          {restoredDraft && (
            <div className="alert alert-info py-2 small d-flex justify-content-between align-items-center">
              <span>Draft restored from this device (Patient ID is never saved locally).</span>
              <button
                type="button"
                className="btn btn-sm btn-outline-info py-0"
                onClick={() => {
                  clearDraft();
                  idempotencyKeyRef.current = generateIdempotencyKey();
                  reset({});
                }}
              >
                Discard draft
              </button>
            </div>
          )}

          {error && <div className="alert alert-danger">{error}</div>}

          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            {/* Trip metadata */}
            <div className="audit-section-card">
              <div className="audit-section-title">
                <Icon name="clipboard" size={17} /> Trip Information
              </div>
              <div>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label">Patient ID (optional)</label>
                    <input type="text" className="form-control" {...register('patientId')} placeholder="e.g. PT-20260101" />
                    {restoredDraft && !patientIdValue.trim() && (
                      <div className="form-text text-warning fw-semibold" style={{ fontSize: '.74rem' }}>
                        Draft restored — Patient ID is not stored in local drafts for privacy. Re-enter it if applicable before submitting.
                      </div>
                    )}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label">Trip Type</label>
                    <select className="form-select" {...register('tripType')}>
                      <option value="EMERGENCY">🚨 Emergency</option>
                      <option value="TRANSFER">🔄 Transfer</option>
                      <option value="ROUTINE">📋 Routine</option>
                    </select>
                  </div>
                  <div className="col-md-6">
                    <LocationAutocomplete
                      id="trip-from"
                      label="From (origin)"
                      placeholder="Origin location or hospital"
                      value={fromValue}
                      onChange={(val) => setValue('from', val, { shouldDirty: true })}
                      onSelectPlace={(place) => {
                        setFromPlaceId(place?.placeId || null);
                        setFromCoords(
                          place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
                            ? { latitude: place.latitude, longitude: place.longitude }
                            : null
                        );
                      }}
                      rightAction={
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-decoration-none"
                          onClick={() => fetchCurrentLocation(false)}
                          disabled={locating}
                          style={{ fontSize: '.76rem' }}
                        >
                          {locating ? 'Locating…' : '📍 Use current location'}
                        </button>
                      }
                    />
                    {geoMessage && (
                      <div className="form-text text-muted" style={{ fontSize: '.72rem' }}>
                        {geoMessage}
                      </div>
                    )}
                  </div>
                  <div className="col-md-6">
                    <LocationAutocomplete
                      id="trip-to"
                      label="To (destination)"
                      placeholder="Destination hospital or clinic"
                      value={toValue}
                      onChange={(val) => setValue('to', val, { shouldDirty: true })}
                      onSelectPlace={(place) => {
                        setToPlaceId(place?.placeId || null);
                        setToCoords(
                          place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
                            ? { latitude: place.latitude, longitude: place.longitude }
                            : null
                        );
                      }}
                    />
                  </div>
                  {(metricsLoading || routeMetrics || metricsNotice) && (
                    <div className="col-12">
                      {metricsLoading ? (
                        <div className="small text-muted">
                          <span className="spinner-border spinner-border-sm me-2" />
                          Calculating road distance &amp; travel time…
                        </div>
                      ) : routeMetrics ? (
                        <div
                          className="d-inline-flex flex-wrap align-items-center gap-3 px-3 py-2 rounded border"
                          style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#1e3a8a' }}
                        >
                          <span className="small fw-semibold">
                            🛣 Distance: <strong>{routeMetrics.distanceText}</strong>
                          </span>
                          <span className="small fw-semibold">
                            ⏱ Est. Travel Time: <strong>{routeMetrics.durationText}</strong>
                          </span>
                        </div>
                      ) : metricsNotice ? (
                        <div className="small text-warning">{metricsNotice}</div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Checklist */}
            <div className="audit-section-card">
              <div className="audit-section-title justify-content-between mb-3">
                <span className="d-inline-flex align-items-center gap-2">
                  <Icon name="shield" size={17} /> Checklist ({sorted.length} questions)
                </span>
                <span className="badge bg-primary" style={{ fontSize: '.68rem' }}>
                  {sorted.filter((q) => q.required).length} mandatory
                </span>
              </div>
              <div>
                {sorted.map((q, idx) => (
                  <QuestionField
                    key={q.key}
                    q={q}
                    register={register}
                    control={control}
                    setValue={setValue}
                    index={idx}
                    onUploadingChange={handleUploadingChange}
                  />
                ))}
              </div>
            </div>

            <div className="d-flex gap-3 pb-5 audit-fill-actions flex-wrap">
              <button
                type="submit"
                className="btn-hero px-5 py-2"
                disabled={submitting || uploadingCount > 0}
              >
                {submitting
                  ? <><span className="spinner-border spinner-border-sm me-2" />Submitting…</>
                  : uploadingCount > 0
                    ? <><span className="spinner-border spinner-border-sm me-2" />Waiting for upload…</>
                    : <><Icon name="check" size={17} /> Submit Audit</>}
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={handleCancel}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
