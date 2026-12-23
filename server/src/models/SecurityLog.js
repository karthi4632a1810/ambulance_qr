const mongoose = require('mongoose');

const securityLogSchema = new mongoose.Schema(
  {
    event: { type: String, required: true, index: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorRole: { type: String, default: null },
    targetType: { type: String, default: null },
    targetId: { type: String, default: null },
    ip: { type: String, default: null },
    // Strictly non-PHI metadata only (never store passwords, tokens, or patientId)
    meta: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

securityLogSchema.index({ createdAt: -1 });
securityLogSchema.index({ event: 1, createdAt: -1 });

module.exports = mongoose.model('SecurityLog', securityLogSchema);
