/**
 * EMT Scan page: open camera to scan ambulance QR, or enter number plate manually.
 * QR codes encode the audit fill URL (e.g. /audit/:numberPlate/fill?t=token).
 * Manual entry navigates to /audit/:numberPlate; AuditLanding resolves token or prompts.
 */
import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Html5Qrcode } from 'html5-qrcode';
import { getAuditPathFromScanned, isSafeAuditPath } from '../../utils/qrPath';
import Icon from '../../components/Icon';

const SCANNER_ELEMENT_ID = 'audit-scan-reader';
const SCANNER_QRBOX = { width: 260, height: 260 };
const RECENT_PLATES_MAX = 5;

const schema = z.object({
  numberPlate: z.string().trim().min(2, 'Enter a valid number plate'),
});

export default function AuditScan() {
  const navigate = useNavigate();
  const scannerRef = useRef(null);
  const scannedRef = useRef(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [recent] = useState(() => {
    try { return JSON.parse(localStorage.getItem('recentPlates') ?? '[]'); }
    catch { return []; }
  });

  const { register, handleSubmit, setValue, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (!isScanning) return;
    setScanError(null);
    scannedRef.current = false;

    let cancelled = false;
    const config = { fps: 10, qrbox: SCANNER_QRBOX };
    const onSuccess = (decodedText) => {
      if (scannedRef.current) return;
      const path = getAuditPathFromScanned(decodedText);
      if (!isSafeAuditPath(path)) return;
      scannedRef.current = true;
      scannerRef.current?.stop().catch(() => {}).finally(() => {
        scannerRef.current = null;
        setIsScanning(false);
        navigate(path);
      });
    };
    const onFailure = () => {};

    const startCamera = () => {
      if (cancelled) return;
      const element = document.getElementById(SCANNER_ELEMENT_ID);
      if (!element) {
        setScanError('Scanner element not ready. Please try again.');
        setIsScanning(false);
        return;
      }
      const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID);
      scannerRef.current = scanner;

      const tryStart = (facingMode) =>
        scanner.start(
          { facingMode },
          config,
          onSuccess,
          onFailure
        );

      tryStart('environment')
        .catch(() => (cancelled ? null : tryStart('user')))
        .catch((err) => {
          if (cancelled) return;
          const msg = err?.message ?? 'Could not access camera.';
          const secure = typeof window !== 'undefined' && !window.isSecureContext;
          const hint = secure
            ? ' Use HTTPS or localhost and allow camera permission.'
            : ' Allow camera permission for this site or use manual entry below.';
          setScanError(msg + hint);
          setIsScanning(false);
          scannerRef.current = null;
        });
    };

    const timer = setTimeout(startCamera, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      scannerRef.current?.stop().catch(() => {});
      scannerRef.current = null;
    };
  }, [isScanning, navigate]);

  const handleCloseScanner = () => {
    scannerRef.current?.stop().catch(() => {});
    scannerRef.current = null;
    setIsScanning(false);
    setScanError(null);
  };

  const onSubmit = ({ numberPlate }) => {
    const plate = numberPlate.trim().toUpperCase();
    const updated = [plate, ...recent.filter((p) => p !== plate)].slice(0, RECENT_PLATES_MAX);
    try { localStorage.setItem('recentPlates', JSON.stringify(updated)); } catch { /* ignore */ }
    navigate(`/audit/${encodeURIComponent(plate)}`);
  };

  return (
    <div className="row justify-content-center audit-scan-wrap">
      <div className="col-12 col-md-8 col-lg-5 px-0">

        <div className="audit-hero anim-fade-up">
          <div className="audit-hero-icon">
            <Icon name="scan" size={32} strokeWidth={1.7} />
          </div>
          <h3>Start Audit</h3>
          <p className="text-muted small mb-0">
            Scan the QR sticker on the ambulance, or enter the number plate below.
          </p>
        </div>

        {!isScanning ? (
          <>
            <div className="audit-section-card anim-fade-up anim-delay-1">
              <div className="audit-section-title">
                <Icon name="camera" size={17} /> Scan QR code
              </div>
              <p className="text-muted small mb-3">
                Point your camera at the ambulance QR sticker. You may need to allow camera access.
              </p>
              <button
                type="button"
                className="btn-hero w-100 py-2"
                onClick={() => setIsScanning(true)}
              >
                <Icon name="camera" size={17} /> Open camera to scan
              </button>
            </div>
            {scanError && (
              <div className="alert alert-warning py-2 small" role="alert">
                {scanError} Use manual entry below.
              </div>
            )}
          </>
        ) : (
          <div className="audit-section-card anim-fade-in">
            <div id={SCANNER_ELEMENT_ID} className="scan-reader-shell" style={{ width: '100%' }} />
            <button
              type="button"
              className="btn btn-outline-secondary w-100 mt-3"
              onClick={handleCloseScanner}
            >
              <Icon name="close" size={15} /> Cancel scan
            </button>
          </div>
        )}

        <div className="audit-section-card anim-fade-up anim-delay-2">
          <div className="audit-section-title">
            <Icon name="edit" size={17} /> Manual Entry
          </div>
          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <div className="mb-3">
              <label className="form-label" htmlFor="plate-input">Number Plate</label>
              <input
                id="plate-input"
                type="text"
                className={`form-control text-uppercase text-center fw-bold ${errors.numberPlate ? 'is-invalid' : ''}`}
                placeholder="e.g. AMB-001"
                autoCapitalize="characters"
                style={{ fontSize: '1.05rem', letterSpacing: '.06em', padding: '.75rem 1rem' }}
                {...register('numberPlate')}
              />
              {errors.numberPlate && (
                <div className="invalid-feedback">{errors.numberPlate.message}</div>
              )}
            </div>
            <button type="submit" className="btn-hero w-100 py-2">
              <Icon name="ambulance" size={17} /> Proceed to Ambulance
            </button>
          </form>
        </div>

        {recent.length > 0 && (
          <div className="mt-3 anim-fade-up anim-delay-3">
            <p className="section-label mb-2">Recently audited</p>
            <div className="d-flex flex-wrap gap-2">
              {recent.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="plate-badge"
                  style={{ cursor: 'pointer', border: '1px solid #0e2748' }}
                  onClick={() => {
                    setValue('numberPlate', p);
                    navigate(`/audit/${encodeURIComponent(p)}`);
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
