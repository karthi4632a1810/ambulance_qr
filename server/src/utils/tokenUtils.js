const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const JWT_ISSUER = 'ambulance-qr-api';
const JWT_ALGORITHM = 'HS256';

/** Fail fast at startup when JWT secrets are missing, identical, or weak in production. */
const validateJwtConfig = () => {
  const accessSecret = process.env.JWT_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  if (!accessSecret || !refreshSecret) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be set');
  }
  if (accessSecret === refreshSecret) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be distinct values');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    (accessSecret.length < 32 || refreshSecret.length < 32)
  ) {
    throw new Error('JWT secrets must be at least 32 characters in production');
  }
};

const generateAccessToken = (userId, role) =>
  jwt.sign(
    { id: userId, role, type: 'access', jti: crypto.randomUUID() },
    process.env.JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      expiresIn: process.env.JWT_EXPIRES_IN || '15m',
    }
  );

const generateRefreshToken = (userId) =>
  jwt.sign(
    { id: userId, type: 'refresh', jti: crypto.randomUUID() },
    process.env.JWT_REFRESH_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    }
  );

const verifyAccessToken = (token) => {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
  });
  if (decoded.type !== 'access') {
    const err = new Error('Invalid token type');
    err.name = 'JsonWebTokenError';
    throw err;
  }
  return decoded;
};

const verifyRefreshToken = (token) => {
  const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
  });
  if (decoded.type !== 'refresh') {
    const err = new Error('Invalid token type');
    err.name = 'JsonWebTokenError';
    throw err;
  }
  return decoded;
};

/** Generate a cryptographically random hex token (64 chars). */
const generateSecureToken = () => crypto.randomBytes(32).toString('hex');

/** SHA-256 hash of a token — used to store QR tokens and refresh tokens safely. */
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const getQrEncryptionKey = () => {
  const material = process.env.QR_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!material) {
    throw new Error('QR_ENCRYPTION_KEY or JWT_SECRET must be set to encrypt QR tokens');
  }
  return crypto
    .createHash('sha256')
    .update(`${material}:ambulance-qr-token-encryption-v1`)
    .digest();
};

/** Encrypt a raw QR token with AES-256-GCM so admins can re-view stickers without rotating them. */
const encryptQrToken = (token) => {
  const key = getQrEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

/** Decrypt an AES-256-GCM encrypted QR token; returns null if key changed or payload is malformed. */
const decryptQrToken = (payload) => {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getQrEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
};

module.exports = {
  validateJwtConfig,
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  generateSecureToken,
  hashToken,
  encryptQrToken,
  decryptQrToken,
};
