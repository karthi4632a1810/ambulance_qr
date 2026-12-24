const mongoose = require('mongoose');

const responseSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    questionLabel: { type: String, default: null },
    questionType: { type: String, default: null },
    category: { type: String, default: 'General' },
    value: { type: mongoose.Schema.Types.Mixed, default: null },
    evidenceUrl: { type: String, default: null },
    evidenceUrls: { type: [String], default: [] },
    evidenceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Evidence',
      default: null,
    },
  },
  { _id: false }
);

const tripMetaSchema = new mongoose.Schema(
  {
    patientId: { type: String, trim: true },
    tripType: {
      type: String,
      enum: ['EMERGENCY', 'TRANSFER', 'ROUTINE'],
      default: 'EMERGENCY',
    },
    from: { type: String, trim: true },
    to: { type: String, trim: true },
    fromPlaceId: { type: String, trim: true, default: null },
    toPlaceId: { type: String, trim: true, default: null },
    distanceKm: { type: Number, min: 0, default: null },
    distanceText: { type: String, trim: true, default: null },
    durationMinutes: { type: Number, min: 0, default: null },
    durationText: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const geoSchema = new mongoose.Schema(
  {
    latitude: { type: Number, min: -90, max: 90 },
    longitude: { type: Number, min: -180, max: 180 },
  },
  { _id: false }
);

const tripAuditSchema = new mongoose.Schema(
  {
    ambulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ambulance',
      default: null,
      index: true,
    },
    ambulanceNumberPlate: {
      type: String,
      required: true,
      uppercase: true,
      index: true,
    },
    ambulanceType: { type: String, required: true },
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ChecklistTemplate',
      required: true,
    },
    templateName: { type: String, default: null },
    templateVersion: { type: Number, required: true },
    emtUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined,
    },
    tripMeta: { type: tripMetaSchema, default: () => ({}) },
    responses: [responseSchema],
    complianceScore: { type: Number, default: 0, min: 0, max: 100 },
    nonComplianceCount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['SUBMITTED', 'NEED_ACTION', 'CLOSED'],
      default: 'SUBMITTED',
      index: true,
    },
    submittedAt: { type: Date, default: Date.now },
    geo: { type: geoSchema, default: null },
  },
  { timestamps: true }
);

tripAuditSchema.index({ submittedAt: -1 });
tripAuditSchema.index({ ambulanceNumberPlate: 1, submittedAt: -1 });
tripAuditSchema.index({ status: 1, submittedAt: -1 });
tripAuditSchema.index({ emtUserId: 1, submittedAt: -1 });
tripAuditSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

// Immutability guard: submitted audits cannot have core fields altered or deleted
const IMMUTABLE_FIELDS = [
  'ambulanceId',
  'ambulanceNumberPlate',
  'ambulanceType',
  'templateId',
  'templateName',
  'templateVersion',
  'emtUserId',
  'submittedBy',
  'responses',
  'complianceScore',
  'nonComplianceCount',
  'tripMeta',
  'submittedAt',
  'idempotencyKey',
];

const blockImmutableMutation = function (next) {
  const update = this.getUpdate() || {};
  const touched = new Set([
    ...Object.keys(update).filter((k) => !k.startsWith('$')),
    ...Object.keys(update.$set || {}),
    ...Object.keys(update.$unset || {}),
    ...Object.keys(update.$push || {}),
    ...Object.keys(update.$pull || {}),
  ]);
  const violated = IMMUTABLE_FIELDS.filter((f) => touched.has(f));
  if (violated.length > 0) {
    const err = new Error(`Submitted audits are immutable; cannot modify: ${violated.join(', ')}`);
    err.statusCode = 409;
    return next(err);
  }
  next();
};

const blockAuditDelete = function (next) {
  if (this.getOptions?.()?.allowRollbackDelete === true) return next();
  const err = new Error('Submitted audits cannot be deleted');
  err.statusCode = 409;
  return next(err);
};

tripAuditSchema.pre('findOneAndUpdate', blockImmutableMutation);
tripAuditSchema.pre('updateOne', blockImmutableMutation);
tripAuditSchema.pre('updateMany', blockImmutableMutation);
tripAuditSchema.pre('findOneAndDelete', blockAuditDelete);
tripAuditSchema.pre('deleteOne', blockAuditDelete);

module.exports = mongoose.model('TripAudit', tripAuditSchema);
module.exports.IMMUTABLE_FIELDS = IMMUTABLE_FIELDS;
