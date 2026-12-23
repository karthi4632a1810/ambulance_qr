const mongoose = require('mongoose');

const AMBULANCE_TYPES = ['BLS', 'ALS', 'TRANSPORT'];

const ambulanceSchema = new mongoose.Schema(
  {
    numberPlate: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    type: { type: String, enum: AMBULANCE_TYPES, required: true },
    station: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    // SHA-256 hash of the raw QR token for constant-lookup verification
    qrTokenHash: { type: String, default: null, select: false },
    // AES-256-GCM encrypted raw QR token so admins can re-view/download without rotating
    qrTokenEncrypted: { type: String, default: null, select: false },
    lastQrRotatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Ambulance', ambulanceSchema);
module.exports.AMBULANCE_TYPES = AMBULANCE_TYPES;
