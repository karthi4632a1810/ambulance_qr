const { z } = require('zod');

const SAFE_UPLOAD_PATH_RE = /^\/uploads\/[a-zA-Z0-9._-]+\.(jpe?g|png|webp)$/i;

/**
 * Accepts either a relative upload path returned by POST /api/uploads/evidence
 * (e.g. "/uploads/<uuid>.jpg") or an explicit http/https URL.
 * Rejects path traversal (".."), protocol-relative URLs ("//evil.com"),
 * and dangerous schemes ("javascript:", "data:", "file:").
 */
const evidenceUrlSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (val === '') return false;
    if (val.startsWith('/uploads/')) {
      if (val.includes('..') || val.includes('\\')) return false;
      return SAFE_UPLOAD_PATH_RE.test(val);
    }
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Invalid evidence URL — expected an uploaded image path or http(s) URL')
  .optional()
  .nullable();

module.exports = { evidenceUrlSchema, SAFE_UPLOAD_PATH_RE };
