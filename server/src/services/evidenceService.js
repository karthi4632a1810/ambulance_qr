const fs = require('fs');
const path = require('path');
const Evidence = require('../models/Evidence');
const { UPLOADS_DIR } = require('../middleware/upload');
const logger = require('../utils/logger');

const extractFilenameFromUploadUrl = (url) => {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
  const filename = url.slice('/uploads/'.length);
  if (!filename || filename.includes('/') || filename.includes('..') || filename.includes('\\')) {
    return null;
  }
  return filename;
};

/**
 * Verifies every local /uploads/* URL referenced by an audit or corrective action:
 *  - Exists in the Evidence collection (not deleted)
 *  - Has not already been attached to another record
 *  - Belongs to the uploading user (unless privileged override is set)
 * Returns Map<url, EvidenceDoc> for linking evidenceId & marking attached.
 */
const validateEvidenceOwnership = async ({ urls, uploaderId, allowAnyUploader = false }) => {
  const uniqueLocalUrls = [...new Set((urls || []).filter((u) => typeof u === 'string' && u.startsWith('/uploads/')))];
  const map = new Map();
  if (uniqueLocalUrls.length === 0) return map;

  const docs = await Evidence.find({ url: { $in: uniqueLocalUrls } });
  const docsByUrl = new Map(docs.map((d) => [d.url, d]));

  for (const url of uniqueLocalUrls) {
    const doc = docsByUrl.get(url);
    if (!doc || doc.status === 'DELETED') {
      const err = new Error(`Uploaded evidence not found or expired: ${url}`);
      err.statusCode = 400;
      throw err;
    }
    if (doc.status === 'ATTACHED') {
      const err = new Error('Evidence file is already attached to another record');
      err.statusCode = 409;
      throw err;
    }
    if (!allowAnyUploader && String(doc.uploadedBy) !== String(uploaderId)) {
      const err = new Error('You do not have permission to attach this evidence file');
      err.statusCode = 403;
      throw err;
    }
    map.set(url, doc);
  }

  return map;
};

/** Mark validated Evidence records as ATTACHED to their owning audit or action. */
const attachEvidenceRecords = async ({ evidenceDocs, attachedToType, attachedToId, questionKeysByUrl = {} }) => {
  if (!evidenceDocs || evidenceDocs.length === 0) return;
  const now = new Date();
  await Promise.all(
    evidenceDocs.map((doc) =>
      Evidence.updateOne(
        { _id: doc._id },
        {
          $set: {
            status: 'ATTACHED',
            attachedToType,
            attachedToId,
            questionKey: questionKeysByUrl[doc.url] || doc.questionKey || null,
            attachedAt: now,
          },
        }
      )
    )
  );
};

/** Release attached Evidence back to PENDING if an audit creation rolls back. */
const releaseEvidenceRecords = async (evidenceDocs) => {
  if (!evidenceDocs || evidenceDocs.length === 0) return;
  await Evidence.updateMany(
    { _id: { $in: evidenceDocs.map((d) => d._id) } },
    { $set: { status: 'PENDING', attachedToType: null, attachedToId: null, attachedAt: null } }
  ).catch(() => {});
};

/**
 * Safely remove unattached PENDING evidence older than maxAgeHours.
 * Never touches ATTACHED evidence linked to submitted audits or corrective actions.
 */
const cleanupOrphanEvidence = async ({
  maxAgeHours = Number(process.env.EVIDENCE_ORPHAN_MAX_AGE_HOURS || 24),
  dryRun = false,
} = {}) => {
  const cutoff = new Date(Date.now() - Math.max(1, maxAgeHours) * 60 * 60 * 1000);
  const orphans = await Evidence.find({
    status: 'PENDING',
    createdAt: { $lt: cutoff },
  }).lean();

  let deletedFiles = 0;
  let deletedRecords = 0;

  for (const item of orphans) {
    if (dryRun) {
      deletedRecords += 1;
      continue;
    }
    const resolved = path.resolve(UPLOADS_DIR, item.filename);
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
        deletedFiles += 1;
      } catch (err) {
        logger.warn({ err, filename: item.filename }, 'Failed to unlink orphan evidence file');
      }
    }
    await Evidence.updateOne(
      { _id: item._id, status: 'PENDING' },
      { $set: { status: 'DELETED', deletedAt: new Date() } }
    );
    deletedRecords += 1;
  }

  return { cutoff: cutoff.toISOString(), found: orphans.length, deletedFiles, deletedRecords, dryRun };
};

module.exports = {
  extractFilenameFromUploadUrl,
  validateEvidenceOwnership,
  attachEvidenceRecords,
  releaseEvidenceRecords,
  cleanupOrphanEvidence,
};
