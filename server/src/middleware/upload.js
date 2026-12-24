const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const path = require('path');

const UPLOADS_DIR = path.resolve(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const CANONICAL_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = CANONICAL_EXT[file.mimetype] || '.jpg';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedExts = ALLOWED_MIME_TO_EXT[mime];
  if (allowedExts && allowedExts.includes(ext)) {
    return cb(null, true);
  }
  const err = new Error('Only image files (JPEG, JPG, PNG, WEBP) are allowed');
  err.code = 'INVALID_FILE_TYPE';
  cb(err);
};

const getMaxUploadBytes = () => {
  const mb = Number(process.env.MAX_UPLOAD_SIZE_MB || 5);
  const clamped = Number.isFinite(mb) && mb > 0 && mb <= 25 ? mb : 5;
  return Math.round(clamped * 1024 * 1024);
};

const sanitizeOriginalName = (name = '') =>
  path.basename(String(name)).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120);

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: getMaxUploadBytes() },
});

module.exports = upload;
module.exports.UPLOADS_DIR = UPLOADS_DIR;
module.exports.getMaxUploadBytes = getMaxUploadBytes;
module.exports.sanitizeOriginalName = sanitizeOriginalName;
