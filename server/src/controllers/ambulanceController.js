const crypto = require('crypto');
const Ambulance = require('../models/Ambulance');
const TripAudit = require('../models/TripAudit');
const { generateQRCode } = require('../utils/qrGenerator');
const {
  generateSecureToken,
  hashToken,
  encryptQrToken,
  decryptQrToken,
} = require('../utils/tokenUtils');
const logger = require('../utils/logger');
const { recordSecurityEvent } = require('../utils/securityLog');

/** Build the public QR URL that encodes into the QR image.
 * For security, QR codes point to the login page with a returnTo param,
 * so scanning always starts from the login screen (fresh EMT credentials)
 * and then redirects into the audit fill page.
 */
const buildQrUrl = (numberPlate, token) => {
  const base = process.env.CLIENT_URL || 'https://localhost:5173';
  const targetPath = `/audit/${encodeURIComponent(numberPlate)}/fill?t=${token}`;
  const encodedReturnTo = encodeURIComponent(targetPath);
  return `${base}/login?returnTo=${encodedReturnTo}`;
};

const buildQr = async (ambulance) => {
  const token = generateSecureToken();
  const qrUrl = buildQrUrl(ambulance.numberPlate, token);
  const qrBase64 = await generateQRCode(qrUrl);
  return { token, qrBase64 };
};

const listAmbulances = async (req, res) => {
  const filter = {};
  if (req.query.isActive !== undefined) filter.isActive = req.query.isActive === 'true';
  if (req.query.type) filter.type = req.query.type;

  const ambulances = await Ambulance.find(filter).sort('-createdAt');
  res.json({ success: true, count: ambulances.length, ambulances });
};

const getAmbulance = async (req, res, next) => {
  const ambulance = await Ambulance.findById(req.params.id);
  if (!ambulance) {
    const err = new Error('Ambulance not found');
    err.statusCode = 404;
    return next(err);
  }
  res.json({ success: true, ambulance });
};

const createAmbulance = async (req, res, next) => {
  const { numberPlate, type, station } = req.body;

  const existing = await Ambulance.findOne({ numberPlate });
  if (existing) {
    const err = new Error('Number plate already exists');
    err.statusCode = 409;
    return next(err);
  }

  const ambulance = await Ambulance.create({ numberPlate, type, station });

  // Generate initial QR
  const { token, qrBase64 } = await buildQr(ambulance);
  const now = new Date();
  ambulance.qrTokenHash = hashToken(token);
  ambulance.qrTokenEncrypted = encryptQrToken(token);
  ambulance.lastQrRotatedAt = now;
  ambulance.lastQrRotatedBy = req.user?._id || null;
  ambulance.qrRotationHistory.push({
    rotatedBy: req.user?._id || null,
    rotatedAt: now,
    reason: 'Initial QR issuance',
  });
  await ambulance.save();

  logger.info({ numberPlate, type }, 'Ambulance created');
  res.status(201).json({ success: true, ambulance, qrBase64 });
};

const updateAmbulance = async (req, res, next) => {
  const existing = await Ambulance.findById(req.params.id);
  if (!existing) {
    const err = new Error('Ambulance not found');
    err.statusCode = 404;
    return next(err);
  }

  const plateChanging =
    req.body.numberPlate && req.body.numberPlate !== existing.numberPlate;
  const typeChanging = req.body.type && req.body.type !== existing.type;

  if (plateChanging || typeChanging) {
    const hasAudits = await TripAudit.exists({
      ambulanceNumberPlate: existing.numberPlate,
    });
    if (hasAudits) {
      const err = new Error(
        'Cannot change number plate or type of an ambulance that already has audit history.'
      );
      err.statusCode = 409;
      return next(err);
    }
  }

  Object.assign(existing, req.body);
  await existing.save();

  await recordSecurityEvent({
    event: 'AMBULANCE_UPDATED',
    req,
    targetType: 'Ambulance',
    targetId: existing._id,
    meta: { numberPlate: existing.numberPlate, fields: Object.keys(req.body) },
  });
  res.json({ success: true, ambulance: existing });
};

const deleteAmbulance = async (req, res, next) => {
  const existing = await Ambulance.findById(req.params.id);
  if (!existing) {
    const err = new Error('Ambulance not found');
    err.statusCode = 404;
    return next(err);
  }

  const hasAudits = await TripAudit.exists({
    ambulanceNumberPlate: existing.numberPlate,
  });
  if (hasAudits) {
    const err = new Error(
      'Cannot delete an ambulance with existing audit history. Deactivate it instead.'
    );
    err.statusCode = 409;
    return next(err);
  }

  await Ambulance.findByIdAndDelete(existing._id);
  logger.info({ numberPlate: existing.numberPlate }, 'Ambulance deleted');
  await recordSecurityEvent({
    event: 'AMBULANCE_DELETED',
    req,
    targetType: 'Ambulance',
    targetId: existing._id,
    meta: { numberPlate: existing.numberPlate },
  });
  res.json({ success: true, message: 'Ambulance deleted' });
};

/** Read-only: re-render the current QR sticker without rotating its token. */
const getQr = async (req, res, next) => {
  const ambulance = await Ambulance.findById(req.params.id).select('+qrTokenEncrypted');
  if (!ambulance) {
    const err = new Error('Ambulance not found');
    err.statusCode = 404;
    return next(err);
  }

  const rawToken = decryptQrToken(ambulance.qrTokenEncrypted);
  if (!rawToken) {
    return res.status(404).json({
      success: false,
      code: 'QR_NOT_CACHED',
      message: 'QR image is unavailable for this existing sticker. Use Rotate QR to generate a new downloadable sticker.',
    });
  }

  const qrUrl = buildQrUrl(ambulance.numberPlate, rawToken);
  const qrBase64 = await generateQRCode(qrUrl);
  res.json({ success: true, qrBase64, rotatedAt: ambulance.lastQrRotatedAt });
};

const rotateQr = async (req, res, next) => {
  const ambulance = await Ambulance.findById(req.params.id).select('+qrTokenHash +qrTokenEncrypted');
  if (!ambulance) {
    const err = new Error('Ambulance not found');
    err.statusCode = 404;
    return next(err);
  }

  const reason = (req.body?.reason || '').trim() || 'Manual QR rotation';
  const now = new Date();
  const { token, qrBase64 } = await buildQr(ambulance);
  ambulance.qrTokenHash = hashToken(token);
  ambulance.qrTokenEncrypted = encryptQrToken(token);
  ambulance.lastQrRotatedAt = now;
  ambulance.lastQrRotatedBy = req.user?._id || null;
  ambulance.qrRotationHistory.push({
    rotatedBy: req.user?._id || null,
    rotatedAt: now,
    reason,
  });
  // Cap embedded rotation log to last 50 rotations to prevent unbounded growth
  if (ambulance.qrRotationHistory.length > 50) {
    ambulance.qrRotationHistory = ambulance.qrRotationHistory.slice(-50);
  }
  await ambulance.save();

  logger.info({ numberPlate: ambulance.numberPlate, rotatedBy: req.user?._id, reason }, 'QR rotated');
  await recordSecurityEvent({
    event: 'QR_ROTATED',
    req,
    targetType: 'Ambulance',
    targetId: ambulance._id,
    meta: { numberPlate: ambulance.numberPlate, reason },
  });
  res.json({ success: true, qrBase64, rotatedAt: ambulance.lastQrRotatedAt, reason });
};

/** Validate QR token and return ambulance + active template.
 *  EMT users must always supply a valid QR token (?t=); manual entry is disabled.
 *  ADMIN / SUPERVISOR / ASSESSOR_VIEW may view ambulance metadata read-only without t=.
 */
const resolveQr = async (req, res, next) => {
  const { numberPlate } = req.params;
  const { t: token } = req.query;

  const bypassToken = !!req.user && req.user.role !== 'EMT';

  if (!token && !bypassToken) {
    const err = new Error('QR token is missing. Please scan the ambulance QR sticker.');
    err.statusCode = 400;
    return next(err);
  }

  const ChecklistTemplate = require('../models/ChecklistTemplate');

  const ambulance = await Ambulance.findOne({
    numberPlate: numberPlate.toUpperCase(),
  }).select('+qrTokenHash');

  if (!ambulance) {
    const err = new Error('Ambulance not found');
    err.statusCode = 404;
    return next(err);
  }

  // Validate token unless bypassing (constant-time hash comparison)
  if (!bypassToken) {
    const expectedHash = Buffer.from(ambulance.qrTokenHash || '', 'hex');
    const providedHash = Buffer.from(hashToken(String(token)), 'hex');
    const valid =
      expectedHash.length > 0 &&
      expectedHash.length === providedHash.length &&
      crypto.timingSafeEqual(expectedHash, providedHash);
    if (!valid) {
      const err = new Error('Invalid QR code');
      err.statusCode = 401;
      return next(err);
    }
  }

  if (!ambulance.isActive && (!bypassToken || req.user?.role === 'EMT')) {
    const err = new Error('Ambulance is not active');
    err.statusCode = 403;
    return next(err);
  }

  const template = await ChecklistTemplate.findOne({
    ambulanceType: ambulance.type,
    isActive: true,
  });

  if (!template) {
    const err = new Error(`No active checklist template for type ${ambulance.type}`);
    err.statusCode = 404;
    return next(err);
  }

  // Strip sensitive fields before sending
  const ambulanceData = ambulance.toObject();
  delete ambulanceData.qrTokenHash;

  res.json({ success: true, ambulance: ambulanceData, template });
};

module.exports = {
  listAmbulances,
  getAmbulance,
  createAmbulance,
  updateAmbulance,
  deleteAmbulance,
  getQr,
  rotateQr,
  resolveQr,
  buildQrUrl,
};
