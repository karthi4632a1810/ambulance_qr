const DEFAULT_REPORT_TIMEZONE = process.env.REPORT_TIMEZONE || 'Asia/Kolkata';

/**
 * Centralized compliance calculation (single source of truth).
 * Supports YES / NO / NA answers for YESNO questions:
 *  - 'YES' counts as compliant
 *  - 'NO' counts as non-compliant
 *  - 'NA' is excluded from the denominator so it does not skew compliance
 */
const calcCompliance = (questions = [], responses = []) => {
  const yesnoQuestions = questions.filter((q) => q.type === 'YESNO');
  if (yesnoQuestions.length === 0) {
    return { complianceScore: 100, nonComplianceCount: 0, nonCompliantKeys: [], applicableCount: 0 };
  }

  const responseMap = Object.fromEntries(responses.map((r) => [r.key, r]));
  const applicable = yesnoQuestions.filter((q) => responseMap[q.key]?.value !== 'NA');
  if (applicable.length === 0) {
    return { complianceScore: 100, nonComplianceCount: 0, nonCompliantKeys: [], applicableCount: 0 };
  }

  const nonCompliantKeys = applicable
    .filter((q) => responseMap[q.key]?.value === 'NO')
    .map((q) => q.key);

  const complianceScore = Math.round(
    ((applicable.length - nonCompliantKeys.length) / applicable.length) * 100
  );

  return {
    complianceScore,
    nonComplianceCount: nonCompliantKeys.length,
    nonCompliantKeys,
    applicableCount: applicable.length,
  };
};

/**
 * Server-side validation for a single checklist response against its template question.
 */
const validateResponseForQuestion = (q, resp) => {
  const evidenceList = Array.isArray(resp?.evidenceUrls)
    ? resp.evidenceUrls.filter(Boolean)
    : [];
  const hasEvidence = Boolean(resp?.evidenceUrl || evidenceList.length > 0);

  if (q.type === 'PHOTO') {
    const hasPhoto = hasEvidence || Boolean(resp?.value);
    if (q.required && !hasPhoto) {
      return `Photo required for question: "${q.label}"`;
    }
    return null;
  }

  const val = resp?.value;
  const isEmpty = resp === undefined || val === undefined || val === null || val === '';
  if (isEmpty) {
    return q.required ? `Response required for question: "${q.label}"` : null;
  }

  if (q.type === 'YESNO') {
    if (val !== 'YES' && val !== 'NO' && val !== 'NA') {
      return `Answer for "${q.label}" must be YES, NO, or NA`;
    }
    if (val === 'NO' && q.requiresEvidenceIfNo && !hasEvidence) {
      return `Evidence photo is required for NO answer on: "${q.label}"`;
    }
    return null;
  }

  if (q.type === 'TEXT') {
    if (typeof val !== 'string' || val.length > 2000) {
      return `Text response for "${q.label}" must be at most 2000 characters`;
    }
    return null;
  }

  if (q.type === 'DROPDOWN') {
    if (!Array.isArray(q.options) || !q.options.includes(String(val))) {
      return `Invalid option selected for "${q.label}"`;
    }
    return null;
  }

  if (q.type === 'NUMBER') {
    const num = Number(val);
    if (typeof val === 'boolean' || Number.isNaN(num) || !Number.isFinite(num)) {
      return `Finite numeric value required for "${q.label}"`;
    }
    return null;
  }

  if (q.type === 'DATE') {
    if (Number.isNaN(Date.parse(String(val)))) {
      return `Valid date required for "${q.label}"`;
    }
    return null;
  }

  return null;
};

/**
 * Format dates consistently using configured hospital timezone (default Asia/Kolkata).
 */
const formatReportDate = (dateValue, timeZone = DEFAULT_REPORT_TIMEZONE) => {
  if (!dateValue) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(dateValue));
  } catch {
    return new Date(dateValue).toISOString();
  }
};

/**
 * Build fleet summary, category-wise compliance, and repeated-issue metrics from audits.
 */
const buildCqiAnalytics = (audits = []) => {
  const summaryMap = {};
  const categoryMap = {};
  const issueCountMap = {};

  for (const a of audits) {
    const plate = a.ambulanceNumberPlate;
    if (!summaryMap[plate]) {
      summaryMap[plate] = {
        numberPlate: plate,
        type: a.ambulanceType,
        totalAudits: 0,
        totalScore: 0,
        submitted: 0,
        needAction: 0,
        closed: 0,
      };
    }
    const s = summaryMap[plate];
    s.totalAudits += 1;
    s.totalScore += a.complianceScore || 0;
    if (a.status === 'SUBMITTED') s.submitted += 1;
    if (a.status === 'NEED_ACTION') s.needAction += 1;
    if (a.status === 'CLOSED') s.closed += 1;

    // Category-wise & repeated failed items from immutable response snapshots
    for (const r of a.responses || []) {
      if (r.value !== 'YES' && r.value !== 'NO') continue;
      const cat = r.category || 'General';
      if (!categoryMap[cat]) {
        categoryMap[cat] = { category: cat, total: 0, compliant: 0, nonCompliant: 0 };
      }
      categoryMap[cat].total += 1;
      if (r.value === 'YES') {
        categoryMap[cat].compliant += 1;
      } else {
        categoryMap[cat].nonCompliant += 1;
        const issueKey = r.key;
        if (!issueCountMap[issueKey]) {
          issueCountMap[issueKey] = {
            key: issueKey,
            label: r.questionLabel || issueKey,
            category: cat,
            count: 0,
          };
        }
        issueCountMap[issueKey].count += 1;
      }
    }
  }

  const summary = Object.values(summaryMap)
    .map((s) => ({
      ...s,
      avgScore: s.totalAudits > 0 ? Math.round(s.totalScore / s.totalAudits) : 0,
    }))
    .sort((a, b) => a.avgScore - b.avgScore);

  const categoryBreakdown = Object.values(categoryMap)
    .map((c) => ({
      ...c,
      complianceScore: c.total > 0 ? Math.round((c.compliant / c.total) * 100) : 100,
    }))
    .sort((a, b) => a.complianceScore - b.complianceScore);

  const repeatedIssues = Object.values(issueCountMap)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return { summary, categoryBreakdown, repeatedIssues };
};

module.exports = {
  calcCompliance,
  validateResponseForQuestion,
  formatReportDate,
  buildCqiAnalytics,
  DEFAULT_REPORT_TIMEZONE,
};
