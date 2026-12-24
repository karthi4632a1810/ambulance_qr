/** Allow only same-origin relative paths (reject "//evil.com", "\\", control chars, schemes). */
export function getSafeReturnTo(raw) {
  if (!raw || typeof raw !== 'string') return null;
  if (
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(raw)
  ) {
    return null;
  }
  return raw;
}

/** Accept only single-slash internal "/audit/..." paths. */
export function isSafeAuditPath(p) {
  return (
    typeof p === 'string' &&
    p.startsWith('/audit/') &&
    !p.startsWith('//') &&
    !p.includes('\\') &&
    !/[\x00-\x1f\x7f]/.test(p)
  );
}

/**
 * Parse scanned QR content into a validated internal "/audit/..." path.
 * Supports backend /login?returnTo=%2Faudit%2F... URLs, direct /audit/... paths,
 * and plain ambulance number plates.
 */
export function getAuditPathFromScanned(decodedText) {
  const raw = (decodedText ?? '').trim();
  if (!raw || raw.startsWith('//') || raw.includes('\\') || /[\x00-\x1f\x7f]/.test(raw)) {
    return null;
  }

  const extractFromUrlParts = (pathname, search) => {
    if (pathname === '/login') {
      const sp = new URLSearchParams(search);
      const returnTo = sp.get('returnTo');
      return isSafeAuditPath(returnTo) ? returnTo : null;
    }
    const candidate = pathname + search;
    return isSafeAuditPath(candidate) ? candidate : null;
  };

  if (raw.startsWith('/')) {
    try {
      const u = new URL(raw, 'http://placeholder.local');
      return extractFromUrlParts(u.pathname, u.search);
    } catch {
      return null;
    }
  }

  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return extractFromUrlParts(url.pathname, url.search);
  } catch {
    if (/[:/]/.test(raw)) return null;
    return `/audit/${encodeURIComponent(raw.toUpperCase())}`;
  }
}
