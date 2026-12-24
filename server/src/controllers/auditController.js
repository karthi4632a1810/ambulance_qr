const TripAudit = require('../models/TripAudit');
const ChecklistTemplate = require('../models/ChecklistTemplate');
const CorrectiveAction = require('../models/CorrectiveAction');
const Ambulance = require('../models/Ambulance');
const logger = require('../utils/logger');
const { parseDateParam, escapeRegex } = require('../utils/dateUtils');
const { redactAuditForRole } = require('../utils/privacy');
const { recordSecurityEvent } = require('../utils/securityLog');
const {
  calcCompliance,
  validateResponseForQuestion,
} = require('../services/complianceService');
const {
  validateEvidenceOwnership,
  attachEvidenceRecords,
  releaseEvidenceRecords,
} = require('../services/evidenceService');

const submitAudit = async (req, res, next) => {
  const { ambulanceNumberPlate, templateId, tripMeta, responses, geo } = req.body;
  const headerKey = req.headers['idempotency-key'];
  const rawKey =
    (typeof headerKey === 'string' && headerKey.trim()) ||
    req.body.idempotencyKey ||
    undefined;
  const idempotencyKey =
    rawKey && rawKey.length >= 8 && rawKey.length <= 128 ? rawKey : undefined;

  // Idempotency replay check: return existing submitted audit instead of duplicating
  if (idempotencyKey) {
    const existing = await TripAudit.findOne({ idempotencyKey });
    if (existing) {
      if (String(existing.emtUserId) !== String(req.user._id)) {
        const err = new Error('Idempotency key already used by another user');
        err.statusCode = 409;
        return next(err);
      }
      return res.status(200).json({
        success: true,
        audit: existing,
        deduplicated: true,
      });
    }
  }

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
  const qMap = new Map(template.questions.map((q) => [q.key, q]));
  const seenKeys = new Set();
  for (const r of responses) {
    if (!qMap.has(r.key)) {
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

  // Validate required, typed, YES/NO/NA, and conditional evidence rules server-side
  for (const q of template.questions) {
    const msg = validateResponseForQuestion(q, responseMap[q.key]);
    if (msg) {
      const err = new Error(msg);
      err.statusCode = 400;
      return next(err);
    }
  }

  // Collect & verify ownership of every referenced local /uploads/* evidence file
  const allEvidenceUrls = [];
  const questionKeysByUrl = {};
  for (const r of responses) {
    const urls = [
      ...(r.evidenceUrl ? [r.evidenceUrl] : []),
      ...(Array.isArray(r.evidenceUrls) ? r.evidenceUrls : []),
    ];
    for (const u of urls) {
      allEvidenceUrls.push(u);
      questionKeysByUrl[u] = r.key;
    }
  }

  const evidenceMap = await validateEvidenceOwnership({
    urls: allEvidenceUrls,
    uploaderId: req.user._id,
    allowAnyUploader: false,
  });

  // Build immutable response snapshots preserving original question metadata & linked evidenceId
  const snapshotResponses = responses.map((r) => {
    const q = qMap.get(r.key);
    const mergedUrls = [
      ...new Set([
        ...(r.evidenceUrl ? [r.evidenceUrl] : []),
        ...(Array.isArray(r.evidenceUrls) ? r.evidenceUrls.filter(Boolean) : []),
      ]),
    ];
    const primaryUrl = r.evidenceUrl || mergedUrls[0] || null;
    const primaryDoc = primaryUrl ? evidenceMap.get(primaryUrl) : null;
    return {
      key: r.key,
      questionLabel: q?.label || r.key,
      questionType: q?.type || null,
      category: q?.category || 'General',
      value: r.value ?? null,
      evidenceUrl: primaryUrl,
      evidenceUrls: mergedUrls,
      evidenceId: primaryDoc?._id || null,
    };
  });

  const { complianceScore, nonComplianceCount, nonCompliantKeys } = calcCompliance(
    template.questions,
    snapshotResponses
  );

  const status = nonComplianceCount > 0 ? 'NEED_ACTION' : 'SUBMITTED';
  const now = new Date();
  const evidenceDocs = [...evidenceMap.values()];

  let audit;
  try {
    audit = await TripAudit.create({
      ambulanceId: ambulance._id,
      ambulanceNumberPlate,
      ambulanceType: ambulance.type,
      templateId,
      templateName: template.name,
      templateVersion: template.version,
      emtUserId: req.user._id,
      submittedBy: req.user._id,
      idempotencyKey,
      tripMeta: tripMeta || {},
      responses: snapshotResponses,
      complianceScore,
      nonComplianceCount,
      status,
      submittedAt: now,
      geo: geo || null,
    });
  } catch (createErr) {
    // Handle concurrent duplicate submit racing on unique idempotencyKey
    if (createErr?.code === 11000 && idempotencyKey) {
      const existing = await TripAudit.findOne({ idempotencyKey });
      if (existing && String(existing.emtUserId) === String(req.user._id)) {
        return res.status(200).json({ success: true, audit: existing, deduplicated: true });
      }
    }
    return next(createErr);
  }

  try {
    // Link evidence metadata records to this audit
    if (evidenceDocs.length > 0) {
      await attachEvidenceRecords({
        evidenceDocs,
        attachedToType: 'TripAudit',
        attachedToId: audit._id,
        questionKeysByUrl,
      });
    }

    // Auto-create corrective action record for non-compliant responses with history
    if (nonComplianceCount > 0) {
      const issues = nonCompliantKeys.map((key) => {
        const q = qMap.get(key);
        return {
          key,
          issueText: `Non-compliant: ${q?.label || key}`,
          priority: q?.requiresEvidenceIfNo ? 'HIGH' : 'MEDIUM',
          status: 'OPEN',
          history: [
            {
              status: 'OPEN',
              action: 'Issue created automatically from failed checklist item',
              actorId: req.user._id,
              actorName: req.user.name || '',
              at: now,
            },
          ],
        };
      });
      await CorrectiveAction.create({
        tripAuditId: audit._id,
        ambulanceId: ambulance._id,
        ambulanceNumberPlate,
        issues,
      });
    }
  } catch (postErr) {
    // Safe compensating rollback so no partial audit or dangling attached evidence remains
    await releaseEvidenceRecords(evidenceDocs);
    await CorrectiveAction.deleteOne({ tripAuditId: audit._id }).catch(() => {});
    await TripAudit.findByIdAndDelete(audit._id)
      .setOptions({ allowRollbackDelete: true })
      .catch(() => {});
    return next(postErr);
  }

  logger.info(
    { requestId: req.id, auditId: audit._id, ambulanceNumberPlate, complianceScore, status },
    'Audit submitted'
  );
  await recordSecurityEvent({
    event: 'AUDIT_SUBMITTED',
    req,
    targetType: 'TripAudit',
    targetId: audit._id,
    meta: {
      ambulanceNumberPlate,
      status,
      complianceScore,
      nonComplianceCount,
      evidenceCount: evidenceDocs.length,
    },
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

  // Data minimization: omit patientId and full responses from list view
  const [audits, total] = await Promise.all([
    TripAudit.find(filter)
      .select('-tripMeta.patientId -responses')
      .populate('emtUserId', 'name email')
      .sort('-submittedAt')
      .skip(skip)
      .limit(limit)
      .lean(),
    TripAudit.countDocuments(filter),
  ]);

  res.json({ success: true, total, page, limit, audits });
};

const getAudit = async (req, res, next) => {
  const auditDoc = await TripAudit.findById(req.params.id)
    .populate('emtUserId', 'name email')
    .populate('submittedBy', 'name email')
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
    .populate('issues.assignedTo', 'name email role')
    .populate('issues.verifiedBy', 'name')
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
