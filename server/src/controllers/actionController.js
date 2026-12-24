const CorrectiveAction = require('../models/CorrectiveAction');
const TripAudit = require('../models/TripAudit');
const User = require('../models/User');
const logger = require('../utils/logger');
const { recordSecurityEvent } = require('../utils/securityLog');
const {
  validateEvidenceOwnership,
  attachEvidenceRecords,
  releaseEvidenceRecords,
} = require('../services/evidenceService');

const OPEN_STATUSES = ['OPEN', 'IN_PROGRESS', 'PENDING_VERIFICATION'];

const isIssueOverdue = (issue) =>
  issue.status !== 'CLOSED' &&
  Boolean(issue.dueDate) &&
  new Date(issue.dueDate).getTime() < Date.now();

const decorateAction = (doc) => {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    ...obj,
    issues: (obj.issues || []).map((i) => ({
      ...i,
      isOverdue: isIssueOverdue(i),
    })),
  };
};

const listOpenActions = async (req, res) => {
  const filter = { 'issues.status': { $in: OPEN_STATUSES } };
  const actions = await CorrectiveAction.find(filter)
    .populate({
      path: 'tripAuditId',
      select: 'ambulanceNumberPlate ambulanceType submittedAt complianceScore emtUserId',
      populate: { path: 'emtUserId', select: 'name email' },
    })
    .populate('issues.assignedTo', 'name email role')
    .populate('issues.verifiedBy', 'name')
    .sort('-createdAt');

  const decorated = actions.map(decorateAction);
  res.json({ success: true, count: decorated.length, actions: decorated });
};

const assignIssue = async (req, res, next) => {
  const { auditId, key } = req.params;
  const { assignedTo, priority, dueDate, note } = req.body;

  const action = await CorrectiveAction.findOne({ tripAuditId: auditId });
  if (!action) {
    const err = new Error('Corrective action not found for this audit');
    err.statusCode = 404;
    return next(err);
  }

  const idx = action.issues.findIndex((i) => i.key === key);
  if (idx === -1) {
    const err = new Error(`Issue "${key}" not found`);
    err.statusCode = 404;
    return next(err);
  }
  const issue = action.issues[idx];
  if (issue.status === 'CLOSED') {
    const err = new Error(`Issue "${key}" is already closed`);
    err.statusCode = 409;
    return next(err);
  }

  let assigneeName = null;
  if (assignedTo) {
    const assignee = await User.findById(assignedTo).select('name isActive');
    if (!assignee || !assignee.isActive) {
      const err = new Error('Assigned user not found or inactive');
      err.statusCode = 400;
      return next(err);
    }
    assigneeName = assignee.name;
    issue.assignedTo = assignee._id;
  } else if (assignedTo === null) {
    issue.assignedTo = null;
  }

  if (priority) issue.priority = priority;
  if (dueDate !== undefined) issue.dueDate = dueDate ? new Date(dueDate) : null;

  issue.history.push({
    status: issue.status,
    action: assigneeName ? `Assigned to ${assigneeName}` : 'Updated assignment/priority/due date',
    note: note || '',
    actorId: req.user._id,
    actorName: req.user.name || '',
    at: new Date(),
  });

  action.markModified('issues');
  await action.save();

  await recordSecurityEvent({
    event: 'CORRECTIVE_ACTION_ASSIGNED',
    req,
    targetType: 'CorrectiveAction',
    targetId: action._id,
    meta: { auditId, key, priority: issue.priority, hasAssignee: Boolean(issue.assignedTo) },
  });

  res.json({ success: true, action: decorateAction(action) });
};

const updateIssueProgress = async (req, res, next) => {
  const { auditId, key } = req.params;
  const { status, actionText, evidenceUrl, note } = req.body;

  const action = await CorrectiveAction.findOne({ tripAuditId: auditId });
  if (!action) {
    const err = new Error('Corrective action not found for this audit');
    err.statusCode = 404;
    return next(err);
  }

  const idx = action.issues.findIndex((i) => i.key === key);
  if (idx === -1) {
    const err = new Error(`Issue "${key}" not found`);
    err.statusCode = 404;
    return next(err);
  }
  const issue = action.issues[idx];
  if (issue.status === 'CLOSED') {
    const err = new Error(`Issue "${key}" is already closed`);
    err.statusCode = 409;
    return next(err);
  }

  const isPrivileged = req.user.role === 'SUPERVISOR' || req.user.role === 'ADMIN';
  const isAssignee = issue.assignedTo && String(issue.assignedTo) === String(req.user._id);
  if (!isPrivileged && !isAssignee) {
    const err = new Error('Only supervisors, admins, or the assigned staff member can update progress');
    err.statusCode = 403;
    return next(err);
  }

  let evidenceDocs = [];
  if (evidenceUrl && evidenceUrl !== issue.evidenceUrl && evidenceUrl.startsWith('/uploads/')) {
    const evidenceMap = await validateEvidenceOwnership({
      urls: [evidenceUrl],
      uploaderId: req.user._id,
      allowAnyUploader: isPrivileged,
    });
    evidenceDocs = [...evidenceMap.values()];
    issue.evidenceUrl = evidenceUrl;
    issue.evidenceId = evidenceDocs[0]?._id || null;
  }

  issue.status = status;
  if (actionText !== undefined) issue.actionText = actionText;
  issue.history.push({
    status,
    action: status === 'PENDING_VERIFICATION' ? 'Submitted for supervisor verification' : 'Marked in progress',
    note: note || '',
    actorId: req.user._id,
    actorName: req.user.name || '',
    at: new Date(),
  });

  action.markModified('issues');
  await action.save();

  if (evidenceDocs.length > 0) {
    await attachEvidenceRecords({
      evidenceDocs,
      attachedToType: 'CorrectiveAction',
      attachedToId: action._id,
      questionKeysByUrl: { [evidenceUrl]: key },
    });
  }

  res.json({ success: true, action: decorateAction(action) });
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

  // Validate resolution keys exist, are not duplicated, and are not already CLOSED
  const existingMap = new Map(action.issues.map((i) => [i.key, i]));
  const seenKeys = new Set();
  const newEvidenceUrls = [];
  const keysByUrl = {};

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
    if (
      r.evidenceUrl &&
      r.evidenceUrl !== existing.evidenceUrl &&
      r.evidenceUrl.startsWith('/uploads/')
    ) {
      newEvidenceUrls.push(r.evidenceUrl);
      keysByUrl[r.evidenceUrl] = r.key;
    }
  }

  const evidenceMap = await validateEvidenceOwnership({
    urls: newEvidenceUrls,
    uploaderId: req.user._id,
    allowAnyUploader: req.user.role === 'ADMIN' || req.user.role === 'SUPERVISOR',
  });
  const evidenceDocs = [...evidenceMap.values()];

  const prevIssuesSnapshot = action.issues.map((i) => i.toObject());
  const prevClosedBy = action.closedBy;
  const prevClosedAt = action.closedAt;

  const now = new Date();
  const resolutionMap = Object.fromEntries(resolutions.map((r) => [r.key, r]));

  action.issues = action.issues.map((issue) => {
    const resolution = resolutionMap[issue.key];
    if (resolution) {
      const obj = issue.toObject();
      const nextUrl =
        resolution.evidenceUrl !== undefined
          ? resolution.evidenceUrl
          : obj.evidenceUrl;
      const attachedDoc = nextUrl ? evidenceMap.get(nextUrl) : null;
      return {
        ...obj,
        actionText: resolution.actionText,
        evidenceUrl: nextUrl,
        evidenceId: attachedDoc?._id || obj.evidenceId || null,
        status: 'CLOSED',
        verifiedBy: req.user._id,
        verifiedAt: now,
        closedBy: req.user._id,
        closedAt: now,
        history: [
          ...(obj.history || []),
          {
            status: 'CLOSED',
            action: 'Verified and closed by supervisor',
            note: resolution.note || resolution.actionText,
            actorId: req.user._id,
            actorName: req.user.name || '',
            at: now,
          },
        ],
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

  try {
    if (evidenceDocs.length > 0) {
      await attachEvidenceRecords({
        evidenceDocs,
        attachedToType: 'CorrectiveAction',
        attachedToId: action._id,
        questionKeysByUrl: keysByUrl,
      });
    }
    if (allClosed) {
      await TripAudit.findByIdAndUpdate(auditId, { $set: { status: 'CLOSED' } });
    }
  } catch (postErr) {
    await releaseEvidenceRecords(evidenceDocs);
    action.issues = prevIssuesSnapshot;
    action.closedBy = prevClosedBy;
    action.closedAt = prevClosedAt;
    await action.save().catch(() => {});
    return next(postErr);
  }

  logger.info(
    { requestId: req.id, auditId, closedBy: req.user._id, allClosed },
    'Corrective action updated'
  );
  await recordSecurityEvent({
    event: allClosed ? 'CORRECTIVE_ACTION_CLOSED' : 'CORRECTIVE_ACTION_UPDATED',
    req,
    targetType: 'CorrectiveAction',
    targetId: action._id,
    meta: { auditId, resolvedCount: resolutions.length, allClosed },
  });

  res.json({ success: true, action: decorateAction(action), fullyResolved: allClosed });
};

const getActionByAudit = async (req, res, next) => {
  const action = await CorrectiveAction.findOne({
    tripAuditId: req.params.auditId,
  })
    .populate('closedBy', 'name')
    .populate('issues.assignedTo', 'name email role')
    .populate('issues.verifiedBy', 'name')
    .populate('issues.closedBy', 'name');

  if (!action) {
    const err = new Error('Corrective action not found');
    err.statusCode = 404;
    return next(err);
  }
  res.json({ success: true, action: decorateAction(action) });
};

module.exports = {
  listOpenActions,
  assignIssue,
  updateIssueProgress,
  closeAction,
  getActionByAudit,
  isIssueOverdue,
};
