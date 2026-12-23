const CorrectiveAction = require('../models/CorrectiveAction');
const TripAudit = require('../models/TripAudit');
const logger = require('../utils/logger');
const { recordSecurityEvent } = require('../utils/securityLog');

const listOpenActions = async (req, res) => {
  const actions = await CorrectiveAction.find({ 'issues.status': 'OPEN' })
    .populate({
      path: 'tripAuditId',
      select: 'ambulanceNumberPlate ambulanceType submittedAt complianceScore emtUserId',
      populate: { path: 'emtUserId', select: 'name email' },
    })
    .sort('-createdAt');

  res.json({ success: true, count: actions.length, actions });
};

const closeAction = async (req, res, next) => {
  const { auditId } = req.params;
  const { issues: resolutions } = req.body;

  const action = await CorrectiveAction.findOne({ tripAuditId: auditId });
  if (!action) {
    const err = new Error('Corrective action not found for this audit');
    err.statusCode = 404;
    return next(err);
  }

  // Validate resolution keys exist, are not duplicated, and are currently OPEN
  const existingMap = new Map(action.issues.map((i) => [i.key, i]));
  const seenKeys = new Set();
  for (const r of resolutions) {
    if (seenKeys.has(r.key)) {
      const err = new Error(`Duplicate resolution key: "${r.key}"`);
      err.statusCode = 400;
      return next(err);
    }
    seenKeys.add(r.key);
    const existing = existingMap.get(r.key);
    if (!existing) {
      const err = new Error(`Unknown issue key: "${r.key}"`);
      err.statusCode = 400;
      return next(err);
    }
    if (existing.status === 'CLOSED') {
      const err = new Error(`Issue "${r.key}" is already closed`);
      err.statusCode = 409;
      return next(err);
    }
  }

  const prevIssuesSnapshot = action.issues.map((i) => i.toObject());
  const prevClosedBy = action.closedBy;
  const prevClosedAt = action.closedAt;

  const now = new Date();
  const resolutionMap = Object.fromEntries(resolutions.map((r) => [r.key, r]));

  action.issues = action.issues.map((issue) => {
    const resolution = resolutionMap[issue.key];
    if (resolution) {
      return {
        ...issue.toObject(),
        actionText: resolution.actionText,
        // Preserve existing evidence when caller omits the field
        evidenceUrl:
          resolution.evidenceUrl !== undefined
            ? resolution.evidenceUrl
            : issue.evidenceUrl,
        status: 'CLOSED',
        closedBy: req.user._id,
        closedAt: now,
      };
    }
    return issue;
  });

  const allClosed = action.issues.every((i) => i.status === 'CLOSED');
  if (allClosed) {
    action.closedBy = req.user._id;
    action.closedAt = now;
  }

  await action.save();

  if (allClosed) {
    try {
      await TripAudit.findByIdAndUpdate(auditId, { status: 'CLOSED' });
    } catch (auditErr) {
      // Compensating rollback so audit and corrective action stay consistent
      action.issues = prevIssuesSnapshot;
      action.closedBy = prevClosedBy;
      action.closedAt = prevClosedAt;
      await action.save().catch(() => {});
      return next(auditErr);
    }
  }

  logger.info(
    { auditId, closedBy: req.user._id, allClosed },
    'Corrective action updated'
  );
  await recordSecurityEvent({
    event: allClosed ? 'CORRECTIVE_ACTION_CLOSED' : 'CORRECTIVE_ACTION_UPDATED',
    req,
    targetType: 'CorrectiveAction',
    targetId: action._id,
    meta: { auditId, resolvedCount: resolutions.length, allClosed },
  });

  res.json({ success: true, action, fullyResolved: allClosed });
};

const getActionByAudit = async (req, res, next) => {
  const action = await CorrectiveAction.findOne({
    tripAuditId: req.params.auditId,
  })
    .populate('closedBy', 'name')
    .populate('issues.closedBy', 'name');

  if (!action) {
    const err = new Error('Corrective action not found');
    err.statusCode = 404;
    return next(err);
  }
  res.json({ success: true, action });
};

module.exports = { listOpenActions, closeAction, getActionByAudit };
