const crypto = require('crypto');
const logger = require('../utils/logger');

const SAFE_REQ_ID_RE = /^[a-zA-Z0-9._-]{8,64}$/;

/**
 * Attaches a correlation request ID (reusing safe incoming X-Request-Id or
 * generating a UUID), sets the response header, and logs structured request completion.
 */
const requestId = (req, res, next) => {
  const incoming = req.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && SAFE_REQ_ID_RE.test(incoming)
      ? incoming
      : crypto.randomUUID();

  req.id = id;
  req.log = logger.child({ requestId: id });
  res.setHeader('X-Request-Id', id);

  const startedAt = Date.now();
  res.on('finish', () => {
    // Log path only (never query string to avoid leaking sensitive params)
    req.log.info(
      {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
        userId: req.user?._id ? String(req.user._id) : undefined,
      },
      'HTTP request completed'
    );
  });

  next();
};

module.exports = requestId;
