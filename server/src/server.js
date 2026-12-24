const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const app = require('./app');
const connectDB = require('./config/db');
const logger = require('./utils/logger');
const { validateJwtConfig } = require('./utils/tokenUtils');
const { cleanupOrphanEvidence } = require('./services/evidenceService');

const PORT = process.env.PORT || 5000;

const start = async () => {
  // Fail fast if JWT secrets are missing, identical, or weak in production
  validateJwtConfig();

  // Connect to MongoDB before accepting traffic
  await connectDB();

  // Periodically clean up unattached PENDING uploads older than configured cutoff (default 24h)
  const runOrphanCleanup = async () => {
    try {
      const result = await cleanupOrphanEvidence();
      if (result.deletedRecords > 0) {
        logger.info(result, 'Orphan evidence cleanup completed');
      }
    } catch (err) {
      logger.warn({ err }, 'Orphan evidence cleanup failed');
    }
  };
  runOrphanCleanup();
  const cleanupTimer = setInterval(runOrphanCleanup, 6 * 60 * 60 * 1000);
  cleanupTimer.unref();

  const server = app.listen(PORT, "0.0.0.0", () => {
    logger.info(
      `🚑  Server listening on port ${PORT}  [${process.env.NODE_ENV || 'development'}]`
    );
  });

  // ── Graceful shutdown ────────────────────────────────────────────────────
  const shutdown = (signal) => {
    logger.warn(`${signal} received — shutting down gracefully`);
    server.close(async () => {
      try {
        await mongoose.connection.close();
      } catch (err) {
        logger.warn({ err }, 'Error closing MongoDB connection');
      }
      logger.info('HTTP server and database closed');
      process.exit(0);
    });
    // Force-kill if server doesn't close in 10 s
    setTimeout(() => {
      logger.error('Forcing shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // ── Unhandled errors ─────────────────────────────────────────────────────
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled Promise Rejection — shutting down');
    server.close(() => process.exit(1));
    setTimeout(() => process.exit(1), 10_000).unref();
  });

  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught Exception — shutting down');
    process.exit(1);
  });
};

start();
