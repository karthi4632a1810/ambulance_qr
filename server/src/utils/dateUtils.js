const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse a query date string safely.
 * Date-only "YYYY-MM-DD" strings resolve to UTC start-of-day or end-of-day.
 */
const parseDateParam = (value, isEndOfDay = false) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  const parsed = DATE_ONLY_RE.test(trimmed)
    ? new Date(`${trimmed}T${isEndOfDay ? '23:59:59.999' : '00:00:00.000'}Z`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  if (isEndOfDay && !DATE_ONLY_RE.test(trimmed)) {
    parsed.setUTCHours(23, 59, 59, 999);
  }
  return parsed;
};

/** Escape user input before constructing a MongoDB $regex expression. */
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { parseDateParam, escapeRegex, DATE_ONLY_RE };
