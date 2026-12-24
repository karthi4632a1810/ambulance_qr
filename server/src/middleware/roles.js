const { recordSecurityEvent } = require('../utils/securityLog');

/**
 * Role-Based Access Control middleware.
 *
 * Usage:  router.delete('/:id', protect, authorize('ADMIN'), handler)
 *
 * Errors are forwarded to the centralised errorHandler via next(err).
 */
const authorize = (...roles) =>
  (req, _res, next) => {
    if (!req.user) {
      const err = new Error('Not authenticated');
      err.statusCode = 401;
      return next(err);
    }

    if (!roles.includes(req.user.role)) {
      recordSecurityEvent({
        event: 'AUTHZ_DENIED',
        req,
        targetType: 'Route',
        targetId: `${req.method} ${req.originalUrl.split('?')[0]}`,
        meta: { requiredRoles: roles, actualRole: req.user.role },
      });
      const err = new Error(
        `Role '${req.user.role}' is not authorized to access this resource`
      );
      err.statusCode = 403;
      return next(err);
    }

    next();
  };

module.exports = { authorize };
