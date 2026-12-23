const fs = require('fs');
const path = require('path');
const TripAudit = require('../models/TripAudit');
const CorrectiveAction = require('../models/CorrectiveAction');
const { UPLOADS_DIR } = require('../middleware/upload');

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

const uploadEvidence = (req, res, next) => {
  if (!req.file) {
    const err = new Error('No file uploaded');
    err.statusCode = 400;
    return next(err);
  }

  if (!hasValidImageSignature(req.file.path)) {
    fs.unlink(req.file.path, () => {});
    const err = new Error('Invalid image file content. Only real JPEG, PNG, and WEBP images are allowed.');
    err.statusCode = 400;
    return next(err);
  }

  const fileUrl = `/uploads/${req.file.filename}`;
  res.status(201).json({ success: true, url: fileUrl, filename: req.file.filename });
};

/** Authenticated, role-checked delivery of uploaded evidence photos. */
const getEvidence = async (req, res, next) => {
  const { filename } = req.params;
  if (!filename || filename.includes('..') || !SAFE_FILENAME_RE.test(filename)) {
    const err = new Error('Invalid filename');
    err.statusCode = 400;
    return next(err);
  }

  const evidenceUrl = `/uploads/${filename}`;

  // EMTs may only access evidence attached to their own audits (or linked actions)
  if (req.user.role === 'EMT') {
    const ownAudit = await TripAudit.findOne({
      emtUserId: req.user._id,
      'responses.evidenceUrl': evidenceUrl,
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
