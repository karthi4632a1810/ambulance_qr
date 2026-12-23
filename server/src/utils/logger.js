const pino = require('pino');

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'authorization',
      '*.password',
      '*.refreshToken',
      '*.refreshTokenHash',
      '*.qrToken',
      '*.qrTokenHash',
      '*.qrTokenEncrypted',
      '*.patientId',
      'tripMeta.patientId',
      'err.config.headers.Authorization',
    ],
    censor: '[REDACTED]',
  },
  // pretty-print in dev; structured JSON in production
  transport:
    process.env.NODE_ENV !== 'production'
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } }
      : undefined,
});

module.exports = logger;
