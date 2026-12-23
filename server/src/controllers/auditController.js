const TripAudit = require('../models/TripAudit');
const ChecklistTemplate = require('../models/ChecklistTemplate');
const CorrectiveAction = require('../models/CorrectiveAction');
const Ambulance = require('../models/Ambulance');
const logger = require('../utils/logger');
const { parseDateParam, escapeRegex } = require('../utils/dateUtils');
const { redactAuditForRole } = require('../utils/privacy');
const { recordSecurityEvent } = require('../utils/securityLog');

/**
 * Calculate compliance based on YESNO questions.
 * Returns { complianceScore, nonComplianceCount, nonCompliantKeys }.
 */
const calcCompliance = (questions, responses) => {
  const yesnoKeys = questions
    .filter((q) => q.type === 'YESNO')
    .map((q) => q.key);

  if (yesnoKeys.length === 0) return { complianceScore: 100, nonComplianceCount: 0, nonCompliantKeys: [] };

  const responseMap = Object.fromEntries(responses.map((r) => [r.key, r]));
  const nonCompliantKeys = yesnoKeys.filter((k) => responseMap[k]?.value === 'NO');
  const complianceScore = Math.round(
    ((yesnoKeys.length - nonCompliantKeys.length) / yesnoKeys.length) * 100
  );

  return { complianceScore, nonComplianceCount: nonCompliantKeys.length, nonCompliantKeys };
};

/** Validate a single response value matches the template question definition. */
const validateResponseForQuestion = (q, resp) => {
  if (q.type === 'PHOTO') {
    const hasPhoto = Boolean(resp?.evidenceUrl || resp?.value);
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

  if (q.type === 'YESNO' && val !== 'YES' && val !== 'NO') {
    return `Answer for "${q.label}" must be YES or NO`;
  }
  if (q.type === 'DROPDOWN' && !q.options.includes(String(val))) {
    return `Invalid option selected for "${q.label}"`;
  }
  if (q.type === 'NUMBER' && (typeof val === 'boolean' || Number.isNaN(Number(val)))) {
    return `Numeric value required for "${q.label}"`;
  }
  if (q.type === 'DATE' && Number.isNaN(Date.parse(String(val)))) {
    return `Valid date required for "${q.label}"`;
  }
  return null;
};

const submitAudit = async (req, res, next) => {
  const { ambulanceNumberPlate, templateId, tripMeta, responses, geo } = req.body;

  // Validate ambulance exists and is active
  const ambulance = await Ambulance.findOne({
    numberPlate: ambulanceNumberPlate,
    isActive: true,
  });
  if (!ambulance) {
    const err = new Error('Ambulance not found or inactive');
    err.statusCode = 404;
    return next(err);
  }

  // Validate template
  const template = await ChecklistTemplate.findById(templateId);
  if (!template || !template.isActive) {
    const err = new Error('Template not found or not active');
    err.statusCode = 404;
    return next(err);
  }

  if (template.ambulanceType !== ambulance.type) {
    const err = new Error('Template type does not match ambulance type');
    err.statusCode = 400;
    return next(err);
  }

  // Reject duplicate or unknown response keys
  const validKeys = new Set(template.questions.map((q) => q.key));
  const seenKeys = new Set();
  for (const r of responses) {
    if (!validKeys.has(r.key)) {
      const err = new Error(`Unknown question key in responses: "${r.key}"`);
      err.statusCode = 400;
      return next(err);
    }
    if (seenKeys.has(r.key)) {
      const err = new Error(`Duplicate response key: "${r.key}"`);
      err.statusCode = 400;
      return next(err);
    }
    seenKeys.add(r.key);
  }

  const responseMap = Object.fromEntries(responses.map((r) => [r.key, r]));

  // Validate required & typed questions
  for (const q of template.questions) {
    const msg = validateResponseForQuestion(q, responseMap[q.key]);
    if (msg) {
      const err = new Error(msg);
      err.statusCode = 400;
      return next(err);
    }
  }

  const { complianceScore, nonComplianceCount, nonCompliantKeys } = calcCompliance(
    template.questions,
    responses
  );

  const status = nonComplianceCount > 0 ? 'NEED_ACTION' : 'SUBMITTED';

  const audit = await TripAudit.create({
    ambulanceNumberPlate,
    ambulanceType: ambulance.type,
    templateId,
    templateVersion: template.version,
    emtUserId: req.user._id,
    tripMeta: tripMeta || {},
    responses,
    complianceScore,
    nonComplianceCount,
    status,
    submittedAt: new Date(),
    geo: geo || null,
  });

  // Auto-create corrective action record with compensating rollback on failure
  if (nonComplianceCount > 0) {
    const qMap = Object.fromEntries(template.questions.map((q) => [q.key, q]));
    const issues = nonCompliantKeys.map((key) => ({
      key,
      issueText: `Non-compliant: ${qMap[key]?.label || key}`,
      status: 'OPEN',
    }));
    try {
      await CorrectiveAction.create({ tripAuditId: audit._id, issues });
    } catch (caErr) {
      await TripAudit.findByIdAndDelete(audit._id).catch(() => {});
      return next(caErr);
    }
  }

  logger.info(
    { auditId: audit._id, ambulanceNumberPlate, complianceScore, status },
    'Audit submitted'
  );
  await recordSecurityEvent({
    event: 'AUDIT_SUBMITTED',
    req,
    targetType: 'TripAudit',
    targetId: audit._id,
    meta: { ambulanceNumberPlate, status, complianceScore, nonComplianceCount },
  });

  res.status(201).json({ success: true, audit });
};

const listAudits = async (req, res, next) => {
  const filter = {};
  if (req.query.numberPlate) {
    filter.ambulanceNumberPlate = {
      $regex: escapeRegex(req.query.numberPlate.trim()),
      $options: 'i',
    };
  }
  if (req.query.status) filter.status = req.query.status;
  if (req.query.emtUserId) filter.emtUserId = req.query.emtUserId;

  // Date range filter (UTC-normalized)
  if (req.query.from || req.query.to) {
    const fromDate = req.query.from ? parseDateParam(req.query.from, false) : null;
    const toDate = req.query.to ? parseDateParam(req.query.to, true) : null;
    if (req.query.from && !fromDate) {
      const err = new Error('Invalid from date');
      err.statusCode = 400;
      return next(err);
    }
    if (req.query.to && !toDate) {
      const err = new Error('Invalid to date');
      err.statusCode = 400;
      return next(err);
    }
    if (fromDate && toDate && fromDate > toDate) {
      const err = new Error('From date cannot be after To date');
      err.statusCode = 400;
      return next(err);
    }
    filter.submittedAt = {};
    if (fromDate) filter.submittedAt.$gte = fromDate;
    if (toDate) filter.submittedAt.$lte = toDate;
  }

  // EMT sees only their own audits
  if (req.user.role === 'EMT') filter.emtUserId = req.user._id;

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
  const skip = (page - 1) * limit;

  const [rawAudits, total] = await Promise.all([
    TripAudit.find(filter)
      .populate('emtUserId', 'name email')
      .sort('-submittedAt')
      .skip(skip)
      .limit(limit),
    TripAudit.countDocuments(filter),
  ]);

  const audits = rawAudits.map((a) => redactAuditForRole(a, req.user.role));

  res.json({ success: true, total, page, limit, audits });
};

const getAudit = async (req, res, next) => {
  const auditDoc = await TripAudit.findById(req.params.id)
    .populate('emtUserId', 'name email')
    .populate('templateId', 'name version questions');

  if (!auditDoc) {
    const err = new Error('Audit not found');
    err.statusCode = 404;
    return next(err);
  }

  // EMT can only view their own (guard against orphaned/deleted user ref)
  if (req.user.role === 'EMT') {
    const ownerId = auditDoc.emtUserId?._id || auditDoc.emtUserId;
    if (!ownerId || String(ownerId) !== String(req.user._id)) {
      const err = new Error('Access denied');
      err.statusCode = 403;
      return next(err);
    }
  }

  const action = await CorrectiveAction.findOne({ tripAuditId: auditDoc._id })
    .populate('closedBy', 'name')
    .populate('issues.closedBy', 'name');

  const audit = redactAuditForRole(auditDoc, req.user.role);

  if (auditDoc.tripMeta?.patientId) {
    await recordSecurityEvent({
      event: 'AUDIT_VIEWED_WITH_PATIENT_REF',
      req,
      targetType: 'TripAudit',
      targetId: auditDoc._id,
      meta: { masked: req.user.role === 'ASSESSOR_VIEW' },
    });
  }

  res.json({ success: true, audit, correctiveAction: action });
};

module.exports = {
  submitAudit,
  listAudits,
  getAudit,
  validateResponseForQuestion,
  calcCompliance,
};
