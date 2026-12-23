const SecurityLog = require('../models/SecurityLog');
const logger = require('./logger');

/**
 * Best-effort immutable security/access audit logger.
 * Never throws into request flow and never accepts PHI/secrets.
 */
const recordSecurityEvent = async ({ event, req, actor, targetType, targetId, meta }) => {
  try {
    const resolvedActor = actor || req?.user || null;
    await SecurityLog.create({
      event,
      actorId: resolvedActor?._id || null,
      actorRole: resolvedActor?.role || null,
      targetType: targetType || null,
      targetId: targetId ? String(targetId) : null,
      ip: req?.ip || null,
      meta: meta || null,
    });
  } catch (err) {
    logger.warn({ err, event }, 'Failed to persist security audit log event');
  }
};

module.exports = { recordSecurityEvent };
