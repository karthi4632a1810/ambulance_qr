const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Evidence = require('../models/Evidence');
const TripAudit = require('../models/TripAudit');
const CorrectiveAction = require('../models/CorrectiveAction');
const { UPLOADS_DIR, sanitizeOriginalName } = require('../middleware/upload');
const { recordSecurityEvent } = require('../utils/securityLog');
const logger = require('../utils/logger');

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(jpe?g|png|webp)$/i;

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** Inspect leading file magic bytes to reject disguised non-image uploads. */
const hasValidImageSignature = (filePath) => {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    if (bytesRead < 3) return false;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return true;
    }
    // WebP: RIFF....WEBP
    if (
      bytesRead >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return true;
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
};

const computeFileSha256 = (filePath) => {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
};

const uploadEvidence = async (req, res, next) => {
  if (!req.file) {
    const err = new Error('No file uploaded');
    err.statusCode = 400;
    return next(err);
  }

  if (!hasValidImageSignature(req.file.path)) {
    fs.unlink(req.file.path, () => {});
    logger.warn({ userId: req.user?._id, mime: req.file.mimetype }, 'Rejected upload with invalid magic bytes');
    await recordSecurityEvent({
      event: 'UPLOAD_REJECTED',
      req,
      targetType: 'Evidence',
      meta: { reason: 'invalid_magic_bytes', mime: req.file.mimetype },
    });
    const err = new Error('Invalid image file content. Only real JPEG, PNG, and WEBP images are allowed.');
    err.statusCode = 400;
    return next(err);
  }

  const fileUrl = `/uploads/${req.file.filename}`;
  const ext = path.extname(req.file.filename).toLowerCase();
  const mimeType = MIME_BY_EXT[ext] || req.file.mimetype;
  const sha256 = computeFileSha256(req.file.path);

  const evidence = await Evidence.create({
    filename: req.file.filename,
    url: fileUrl,
    originalName: sanitizeOriginalName(req.file.originalname),
    mimeType,
    sizeBytes: req.file.size,
    sha256,
    uploadedBy: req.user._id,
    status: 'PENDING',
  });

  await recordSecurityEvent({
    event: 'UPLOAD_CREATED',
    req,
    targetType: 'Evidence',
    targetId: evidence._id,
    meta: { mimeType, sizeBytes: req.file.size },
  });

  res.status(201).json({
    success: true,
    evidenceId: evidence._id,
    url: fileUrl,
    filename: req.file.filename,
    mimeType,
    sizeBytes: req.file.size,
  });
};

/** Authenticated, role- and ownership-checked delivery of uploaded evidence photos. */
const getEvidence = async (req, res, next) => {
  const { filename } = req.params;
  if (!filename || filename.includes('..') || !SAFE_FILENAME_RE.test(filename)) {
    const err = new Error('Invalid filename');
    err.statusCode = 400;
    return next(err);
  }

  const evidenceUrl = `/uploads/${filename}`;
  const evidenceDoc = await Evidence.findOne({ filename }).lean();

  if (evidenceDoc?.status === 'DELETED') {
    const err = new Error('Evidence file not found');
    err.statusCode = 404;
    return next(err);
  }

  // Ownership check: EMTs may view their own PENDING uploads or evidence linked to their audits
  if (req.user.role === 'EMT') {
    const isOwnPending =
      evidenceDoc &&
      evidenceDoc.status === 'PENDING' &&
      String(evidenceDoc.uploadedBy) === String(req.user._id);

    if (!isOwnPending) {
      const ownAudit = await TripAudit.findOne({
        emtUserId: req.user._id,
        $or: [
          { 'responses.evidenceUrl': evidenceUrl },
          { 'responses.evidenceUrls': evidenceUrl },
        ],
      }).select('_id').lean();

      if (!ownAudit) {
        const ownAuditIds = await TripAudit.find({ emtUserId: req.user._id })
          .select('_id')
          .lean();
        const ids = ownAuditIds.map((a) => a._id);
        const linkedAction = ids.length
          ? await CorrectiveAction.findOne({
              tripAuditId: { $in: ids },
              'issues.evidenceUrl': evidenceUrl,
            }).select('_id').lean()
          : null;

        if (!linkedAction) {
          const err = new Error('Access denied');
          err.statusCode = 403;
          return next(err);
        }
      }
    }
  } else if (
    req.user.role === 'ASSESSOR_VIEW' &&
    evidenceDoc &&
    evidenceDoc.status !== 'ATTACHED'
  ) {
    // Assessors can only view evidence formally attached to submitted audits/actions
    const err = new Error('Access denied');
    err.statusCode = 403;
    return next(err);
  }

  const resolvedPath = path.resolve(UPLOADS_DIR, filename);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    const err = new Error('Access denied');
    err.statusCode = 403;
    return next(err);
  }

  if (!fs.existsSync(resolvedPath)) {
    const err = new Error('Evidence file not found');
    err.statusCode = 404;
    return next(err);
  }

  const ext = path.extname(filename).toLowerCase();
  res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  return res.sendFile(resolvedPath);
};

module.exports = { uploadEvidence, getEvidence, hasValidImageSignature };
