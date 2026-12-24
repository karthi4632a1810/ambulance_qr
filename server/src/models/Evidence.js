const mongoose = require('mongoose');

const evidenceSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true, unique: true, trim: true },
    url: { type: String, required: true, trim: true },
    originalName: { type: String, default: '', trim: true, maxlength: 180 },
    mimeType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
    },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256: { type: String, default: null },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    attachedToType: {
      type: String,
      enum: ['TripAudit', 'CorrectiveAction', null],
      default: null,
    },
    attachedToId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    questionKey: { type: String, default: null, trim: true },
    status: {
      type: String,
      enum: ['PENDING', 'ATTACHED', 'DELETED'],
      default: 'PENDING',
      index: true,
    },
    attachedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

evidenceSchema.index({ status: 1, createdAt: 1 });
evidenceSchema.index({ url: 1 });

module.exports = mongoose.model('Evidence', evidenceSchema);
