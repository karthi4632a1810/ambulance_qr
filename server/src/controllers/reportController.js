const ExcelJS = require('exceljs');
const puppeteer = require('puppeteer');
const TripAudit = require('../models/TripAudit');
const CorrectiveAction = require('../models/CorrectiveAction');
const logger = require('../utils/logger');
const { parseDateParam } = require('../utils/dateUtils');
const { recordSecurityEvent } = require('../utils/securityLog');
const {
  buildCqiAnalytics,
  formatReportDate,
  DEFAULT_REPORT_TIMEZONE,
} = require('../services/complianceService');

const VALID_STATUSES = ['SUBMITTED', 'NEED_ACTION', 'CLOSED'];
const VALID_TYPES = ['BLS', 'ALS', 'TRANSPORT'];
const MAX_PDF_CONCURRENCY = 2;
const PDF_MAX_ROWS = 200;
let activePdfRenders = 0;

/** Escape untrusted text before interpolating into HTML rendered by Puppeteer. */
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Neutralize Excel formula injection (DDE / CSV / XLSX formula cells). */
const sanitizeExcelCell = (value) => {
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
};

/** Build Mongoose filter from query params with strict scalar type checks. */
const buildFilter = (query = {}) => {
  const filter = {};
  if (query.numberPlate !== undefined && query.numberPlate !== '') {
    if (typeof query.numberPlate !== 'string') {
      const err = new Error('Invalid numberPlate filter');
      err.statusCode = 400;
      throw err;
    }
    filter.ambulanceNumberPlate = query.numberPlate.trim().toUpperCase();
  }
  if (query.ambulanceType !== undefined && query.ambulanceType !== '') {
    if (typeof query.ambulanceType !== 'string' || !VALID_TYPES.includes(query.ambulanceType)) {
      const err = new Error('Invalid ambulanceType filter');
      err.statusCode = 400;
      throw err;
    }
    filter.ambulanceType = query.ambulanceType;
  }
  if (query.status !== undefined && query.status !== '') {
    if (typeof query.status !== 'string' || !VALID_STATUSES.includes(query.status)) {
      const err = new Error('Invalid status filter');
      err.statusCode = 400;
      throw err;
    }
    filter.status = query.status;
  }
  if (query.category !== undefined && query.category !== '') {
    if (typeof query.category !== 'string') {
      const err = new Error('Invalid category filter');
      err.statusCode = 400;
      throw err;
    }
    filter['responses.category'] = query.category.trim();
  }
  if (query.from || query.to) {
    filter.submittedAt = {};
    let fromDate = null;
    let toDate = null;
    if (query.from) {
      fromDate = parseDateParam(query.from, false);
      if (!fromDate) {
        const err = new Error('Invalid from date');
        err.statusCode = 400;
        throw err;
      }
      filter.submittedAt.$gte = fromDate;
    }
    if (query.to) {
      toDate = parseDateParam(query.to, true);
      if (!toDate) {
        const err = new Error('Invalid to date');
        err.statusCode = 400;
        throw err;
      }
      filter.submittedAt.$lte = toDate;
    }
    if (fromDate && toDate && fromDate > toDate) {
      const err = new Error('From date cannot be after To date');
      err.statusCode = 400;
      throw err;
    }
  }
  return filter;
};

const getActionStatusSummary = async (auditIds) => {
  if (!auditIds || auditIds.length === 0) {
    return { open: 0, inProgress: 0, pendingVerification: 0, closed: 0, overdue: 0 };
  }
  const now = new Date();
  const rows = await CorrectiveAction.aggregate([
    { $match: { tripAuditId: { $in: auditIds } } },
    { $unwind: '$issues' },
    {
      $group: {
        _id: null,
        open: { $sum: { $cond: [{ $eq: ['$issues.status', 'OPEN'] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $eq: ['$issues.status', 'IN_PROGRESS'] }, 1, 0] } },
        pendingVerification: {
          $sum: { $cond: [{ $eq: ['$issues.status', 'PENDING_VERIFICATION'] }, 1, 0] },
        },
        closed: { $sum: { $cond: [{ $eq: ['$issues.status', 'CLOSED'] }, 1, 0] } },
        overdue: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $ne: ['$issues.status', 'CLOSED'] },
                  { $ne: ['$issues.dueDate', null] },
                  { $lt: ['$issues.dueDate', now] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
  const r = rows[0];
  return r
    ? {
        open: r.open,
        inProgress: r.inProgress,
        pendingVerification: r.pendingVerification,
        closed: r.closed,
        overdue: r.overdue,
      }
    : { open: 0, inProgress: 0, pendingVerification: 0, closed: 0, overdue: 0 };
};

const buildCqiData = async (filter) => {
  // Project strictly required CQI fields — omits patientId and raw evidence URLs
  const audits = await TripAudit.find(filter)
    .select(
      'ambulanceNumberPlate ambulanceType emtUserId complianceScore nonComplianceCount status submittedAt tripMeta.tripType responses.key responses.questionLabel responses.category responses.value'
    )
    .populate('emtUserId', 'name')
    .sort('-submittedAt')
    .lean();

  const { summary, categoryBreakdown, repeatedIssues } = buildCqiAnalytics(audits);
  const actionSummary = await getActionStatusSummary(audits.map((a) => a._id));

  // Strip raw responses before sending to client or export loops
  const cleanAudits = audits.map(({ responses, ...rest }) => rest);

  return {
    audits: cleanAudits,
    summary,
    categoryBreakdown,
    repeatedIssues,
    actionSummary,
  };
};

const getCqiReport = async (req, res) => {
  const filter = buildFilter(req.query);
  const { audits, summary, categoryBreakdown, repeatedIssues, actionSummary } =
    await buildCqiData(filter);

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
  const skip = (page - 1) * limit;
  const totalAudits = audits.length;
  const avgScore =
    totalAudits > 0
      ? Math.round(audits.reduce((s, a) => s + (a.complianceScore || 0), 0) / totalAudits)
      : 0;

  res.json({
    success: true,
    timezone: DEFAULT_REPORT_TIMEZONE,
    stats: {
      totalAudits,
      avgScore,
      submitted: audits.filter((a) => a.status === 'SUBMITTED').length,
      needAction: audits.filter((a) => a.status === 'NEED_ACTION').length,
      closed: audits.filter((a) => a.status === 'CLOSED').length,
      failedItems: audits.reduce((s, a) => s + (a.nonComplianceCount || 0), 0),
    },
    summary,
    categoryBreakdown,
    repeatedIssues,
    actionSummary,
    total: totalAudits,
    page,
    limit,
    audits: audits.slice(skip, skip + limit),
  });
};

const getCqiExcel = async (req, res) => {
  const filter = buildFilter(req.query);
  const { audits, summary, categoryBreakdown, repeatedIssues } =
    await buildCqiData(filter);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ambulance QR System';
  wb.created = new Date();

  // ── Sheet 1: Fleet Summary ────────────────────────────────────────────────
  const s1 = wb.addWorksheet('Fleet Summary');
  s1.columns = [
    { header: 'Number Plate', key: 'numberPlate', width: 16 },
    { header: 'Type', key: 'type', width: 12 },
    { header: 'Total Audits', key: 'totalAudits', width: 14 },
    { header: 'Avg Compliance %', key: 'avgScore', width: 18 },
    { header: 'Submitted', key: 'submitted', width: 12 },
    { header: 'Need Action', key: 'needAction', width: 14 },
    { header: 'Closed', key: 'closed', width: 12 },
  ];
  s1.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9232D' } };
  s1.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.forEach((row) =>
    s1.addRow({
      ...row,
      numberPlate: sanitizeExcelCell(row.numberPlate),
      type: sanitizeExcelCell(row.type),
    })
  );

  // ── Sheet 2: Category & Repeated Issues ───────────────────────────────────
  const sCat = wb.addWorksheet('Categories & Issues');
  sCat.columns = [
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Total Checks', key: 'total', width: 14 },
    { header: 'Compliant', key: 'compliant', width: 12 },
    { header: 'Failed', key: 'nonCompliant', width: 12 },
    { header: 'Compliance %', key: 'complianceScore', width: 14 },
  ];
  sCat.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0369A1' } };
  sCat.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  categoryBreakdown.forEach((c) =>
    sCat.addRow({ ...c, category: sanitizeExcelCell(c.category) })
  );
  sCat.addRow({});
  sCat.addRow({ category: 'Top Repeated Failed Items', total: 'Count', compliant: 'Category' }).font = { bold: true };
  repeatedIssues.forEach((i) =>
    sCat.addRow({
      category: sanitizeExcelCell(i.label),
      total: i.count,
      compliant: sanitizeExcelCell(i.category),
    })
  );

  // ── Sheet 3: All Audits ───────────────────────────────────────────────────
  const s2 = wb.addWorksheet('All Audits');
  s2.columns = [
    { header: `Date (${DEFAULT_REPORT_TIMEZONE})`, key: 'date', width: 22 },
    { header: 'Number Plate', key: 'plate', width: 16 },
    { header: 'Type', key: 'type', width: 12 },
    { header: 'EMT', key: 'emt', width: 20 },
    { header: 'Compliance %', key: 'score', width: 14 },
    { header: 'Non-Compliance', key: 'nc', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Trip Type', key: 'tripType', width: 14 },
  ];
  s2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF222222' } };
  s2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  audits.forEach((a) => {
    const row = s2.addRow({
      date: formatReportDate(a.submittedAt),
      plate: sanitizeExcelCell(a.ambulanceNumberPlate),
      type: sanitizeExcelCell(a.ambulanceType),
      emt: sanitizeExcelCell(a.emtUserId?.name || '—'),
      score: a.complianceScore,
      nc: a.nonComplianceCount,
      status: sanitizeExcelCell(a.status),
      tripType: sanitizeExcelCell(a.tripMeta?.tripType || '—'),
    });
    if (a.status === 'NEED_ACTION') {
      row.getCell('status').fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFFC107' },
      };
    }
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="cqi-report.xlsx"');
  await recordSecurityEvent({
    event: 'REPORT_EXPORTED',
    req,
    targetType: 'CQIReport',
    meta: { format: 'excel', rows: audits.length },
  });
  await wb.xlsx.write(res);
  res.end();
};

const buildReportHtml = (summary, audits, query, categoryBreakdown = [], repeatedIssues = []) => {
  const truncated = audits.length > PDF_MAX_ROWS;
  const visibleAudits = audits.slice(0, PDF_MAX_ROWS);

  return `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';"/>
<style>
  body { font-family: Arial, sans-serif; margin: 32px; color: #1a1a1a; font-size: 13px; }
  h1 { color: #c0392b; border-bottom: 3px solid #c0392b; padding-bottom: 8px; }
  h2 { color: #333; margin-top: 24px; font-size: 15px; }
  .meta { color: #555; margin-bottom: 20px; }
  .notice { color: #856404; background: #fff3cd; padding: 8px 12px; border-radius: 4px; font-size: 12px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
  th { background: #c0392b; color: #fff; padding: 7px 10px; text-align: left; font-size: 12px; }
  td { padding: 6px 10px; border-bottom: 1px solid #e0e0e0; font-size: 12px; }
  tr:nth-child(even) td { background: #f9f9f9; }
  .badge-need { background: #ffc107; color: #333; padding: 2px 6px; border-radius: 4px; font-size: 11px; }
  .badge-closed { background: #28a745; color: #fff; padding: 2px 6px; border-radius: 4px; font-size: 11px; }
  .badge-submitted { background: #17a2b8; color: #fff; padding: 2px 6px; border-radius: 4px; font-size: 11px; }
  footer { margin-top: 32px; font-size: 11px; color: #888; text-align: center; }
</style>
</head>
<body>
<h1>Ambulance CQI Report — Audit System</h1>
<p class="meta">Generated: ${escapeHtml(formatReportDate(new Date()))} (${escapeHtml(DEFAULT_REPORT_TIMEZONE)})${query.from ? ` | From: ${escapeHtml(query.from)}` : ''}${query.to ? ` | To: ${escapeHtml(query.to)}` : ''}${query.numberPlate ? ` | Plate: ${escapeHtml(query.numberPlate)}` : ''}</p>

<h2>Fleet Summary</h2>
<table>
  <thead><tr><th>Number Plate</th><th>Type</th><th>Audits</th><th>Avg Compliance %</th><th>Submitted</th><th>Need Action</th><th>Closed</th></tr></thead>
  <tbody>
    ${summary.map((s) => `<tr>
      <td><strong>${escapeHtml(s.numberPlate)}</strong></td>
      <td>${escapeHtml(s.type)}</td>
      <td>${escapeHtml(s.totalAudits)}</td>
      <td>${escapeHtml(s.avgScore)}%</td>
      <td>${escapeHtml(s.submitted || 0)}</td>
      <td>${escapeHtml(s.needAction)}</td>
      <td>${escapeHtml(s.closed)}</td>
    </tr>`).join('')}
  </tbody>
</table>

${categoryBreakdown.length > 0 ? `
<h2>Category Compliance</h2>
<table>
  <thead><tr><th>Category</th><th>Checks</th><th>Compliant</th><th>Failed</th><th>Compliance %</th></tr></thead>
  <tbody>
    ${categoryBreakdown.map((c) => `<tr>
      <td>${escapeHtml(c.category)}</td>
      <td>${escapeHtml(c.total)}</td>
      <td>${escapeHtml(c.compliant)}</td>
      <td>${escapeHtml(c.nonCompliant)}</td>
      <td>${escapeHtml(c.complianceScore)}%</td>
    </tr>`).join('')}
  </tbody>
</table>` : ''}

${repeatedIssues.length > 0 ? `
<h2>Top Repeated Failed Items</h2>
<table>
  <thead><tr><th>Checklist Item</th><th>Category</th><th>Failures</th></tr></thead>
  <tbody>
    ${repeatedIssues.map((i) => `<tr>
      <td>${escapeHtml(i.label)}</td>
      <td>${escapeHtml(i.category)}</td>
      <td>${escapeHtml(i.count)}</td>
    </tr>`).join('')}
  </tbody>
</table>` : ''}

<h2>Audit Detail (${escapeHtml(audits.length)} records)</h2>
${truncated ? `<p class="notice">Showing the most recent ${PDF_MAX_ROWS} of ${escapeHtml(audits.length)} records. Download Excel for the full dataset.</p>` : ''}
<table>
  <thead><tr><th>Date</th><th>Plate</th><th>EMT</th><th>Compliance</th><th>NC</th><th>Status</th></tr></thead>
  <tbody>
    ${visibleAudits.map((a) => `<tr>
      <td>${a.submittedAt ? escapeHtml(formatReportDate(a.submittedAt)) : '—'}</td>
      <td>${escapeHtml(a.ambulanceNumberPlate)}</td>
      <td>${escapeHtml(a.emtUserId?.name || '—')}</td>
      <td>${escapeHtml(a.complianceScore)}%</td>
      <td>${escapeHtml(a.nonComplianceCount)}</td>
      <td><span class="badge-${a.status === 'NEED_ACTION' ? 'need' : a.status === 'CLOSED' ? 'closed' : 'submitted'}">${escapeHtml(a.status)}</span></td>
    </tr>`).join('')}
  </tbody>
</table>

<footer>Ambulance QR Audit System — MAPIMS / Adhiparasakthi Hospitals — Confidential</footer>
</body>
</html>`;
};

const getCqiPdf = async (req, res, next) => {
  if (activePdfRenders >= MAX_PDF_CONCURRENCY) {
    const err = new Error('PDF generator is busy — please try again in a few seconds.');
    err.statusCode = 503;
    return next(err);
  }

  activePdfRenders += 1;
  let browser;
  try {
    const filter = buildFilter(req.query);
    const { audits, summary, categoryBreakdown, repeatedIssues } =
      await buildCqiData(filter);
    const html = buildReportHtml(summary, audits, req.query, categoryBreakdown, repeatedIssues);

    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const url = request.url();
      if (url === 'about:blank' || url.startsWith('data:')) {
        request.continue();
      } else {
        request.abort();
      }
    });
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', bottom: '16mm', left: '12mm', right: '12mm' },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="cqi-report.pdf"');
    await recordSecurityEvent({
      event: 'REPORT_EXPORTED',
      req,
      targetType: 'CQIReport',
      meta: { format: 'pdf', rows: audits.length },
    });
    res.send(pdf);
  } catch (error) {
    logger.error({ requestId: req.id, err: error }, 'PDF generation failed');
    next(error);
  } finally {
    activePdfRenders = Math.max(0, activePdfRenders - 1);
    if (browser) {
      await browser.close().catch((closeErr) => {
        logger.warn({ err: closeErr }, 'Failed to close Puppeteer browser');
      });
    }
  }
};

module.exports = {
  getCqiReport,
  getCqiExcel,
  getCqiPdf,
  escapeHtml,
  sanitizeExcelCell,
  buildFilter,
  buildReportHtml,
};
