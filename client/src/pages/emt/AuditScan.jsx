/**
 * EMT Scan page: camera-only ambulance QR scanning.
 * QR codes encode the audit fill URL (e.g. /login?returnTo=/audit/:plate/fill?t=token
 * or direct /audit/:plate/fill?t=token). Manual entry is disabled.
 */
import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { getAuditPathFromScanned, isSafeAuditPath } from '../../utils/qrPath';
import Icon from '../../components/Icon';

const SCANNER_ELEMENT_ID = 'audit-scan-reader';
const SCANNER_QRBOX = { width: 260, height: 260 };

export default function AuditScan() {
  const navigate = useNavigate();
  const scannerRef = useRef(null);
  const scannedRef = useRef(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState(null);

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
            : ' Allow camera permission for this site and try again.';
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

  return (
    <div className="row justify-content-center audit-scan-wrap">
      <div className="col-12 col-md-8 col-lg-5 px-0">

        <div className="audit-hero anim-fade-up">
          <div className="audit-hero-icon">
            <Icon name="scan" size={32} strokeWidth={1.7} />
          </div>
          <h3>Start Audit</h3>
          <p className="text-muted small mb-0">
            Scan the QR sticker on the ambulance to open its checklist.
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
                {scanError}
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

      </div>
    </div>
  );
}
