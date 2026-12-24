const mongoose = require('mongoose');
const User = require('../models/User');
const {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashToken,
} = require('../utils/tokenUtils');
const logger = require('../utils/logger');
const { recordSecurityEvent } = require('../utils/securityLog');

/** Seed the first ADMIN or register subsequent users (ADMIN only). */
const register = async (req, res, next) => {
  const totalUsers = await User.countDocuments();
  const isBootstrap = totalUsers === 0;

  // Bootstrap: allow first user creation without auth (always forced to ADMIN)
  if (!isBootstrap && (!req.user || req.user.role !== 'ADMIN')) {
    const err = new Error('Only ADMIN can register new users');
    err.statusCode = 403;
    return next(err);
  }

  const { name, email, password, role, station } = req.body;
  const assignedRole = isBootstrap ? 'ADMIN' : role;

  const existing = await User.findOne({ email });
  if (existing) {
    const err = new Error('Email is already registered');
    err.statusCode = 409;
    return next(err);
  }

  const user = await User.create({ name, email, password, role: assignedRole, station });
  logger.info({ userId: user._id, role: user.role, isBootstrap }, 'New user registered');
  await recordSecurityEvent({
    event: isBootstrap ? 'BOOTSTRAP_ADMIN_CREATED' : 'USER_REGISTERED',
    req,
    actor: req.user || user,
    targetType: 'User',
    targetId: user._id,
    meta: { role: user.role },
  });
  res.status(201).json({ success: true, user });
};

const REFRESH_COOKIE_NAME = 'ambuqr_refresh';

const parseCookie = (header, name) => {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
};

const setRefreshCookie = (req, res, token) => {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.COOKIE_SECURE === 'true';
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
};

const clearRefreshCookie = (req, res) => {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.COOKIE_SECURE === 'true';
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/api/auth',
  });
};

const login = async (req, res, next) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+password +refreshTokenHash');
  if (!user || !(await user.comparePassword(password))) {
    await recordSecurityEvent({
      event: 'LOGIN_FAILED',
      req,
      actor: user || null,
      targetType: 'User',
      targetId: user?._id || null,
      meta: { reason: user ? 'bad_password' : 'unknown_user' },
    });
    const err = new Error('Invalid email or password');
    err.statusCode = 401;
    return next(err);
  }
  if (!user.isActive) {
    await recordSecurityEvent({
      event: 'LOGIN_BLOCKED_INACTIVE',
      req,
      actor: user,
      targetType: 'User',
      targetId: user._id,
    });
    const err = new Error('Account has been deactivated');
    err.statusCode = 403;
    return next(err);
  }

  const accessToken = generateAccessToken(user._id, user.role);
  const refreshToken = generateRefreshToken(user._id);

  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  logger.info({ userId: user._id }, 'User logged in');
  await recordSecurityEvent({
    event: 'LOGIN_SUCCESS',
    req,
    actor: user,
    targetType: 'User',
    targetId: user._id,
  });
  setRefreshCookie(req, res, refreshToken);
  res.json({ success: true, accessToken, refreshToken, user });
};

const refresh = async (req, res, next) => {
  const refreshToken =
    req.body?.refreshToken || parseCookie(req.headers.cookie, REFRESH_COOKIE_NAME);

  if (!refreshToken) {
    const err = new Error('Refresh token is required');
    err.statusCode = 401;
    return next(err);
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch {
    const err = new Error('Invalid or expired refresh token');
    err.statusCode = 401;
    return next(err);
  }

  const user = await User.findById(decoded.id).select('+refreshTokenHash');
  if (!user || !user.refreshTokenHash) {
    const err = new Error('Session not found — please log in again');
    err.statusCode = 401;
    return next(err);
  }

  if (!user.isActive) {
    user.refreshTokenHash = null;
    await user.save({ validateBeforeSave: false });
    await recordSecurityEvent({
      event: 'REFRESH_BLOCKED_INACTIVE',
      req,
      actor: user,
      targetType: 'User',
      targetId: user._id,
    });
    const err = new Error('Account has been deactivated');
    err.statusCode = 403;
    return next(err);
  }

  if (user.refreshTokenHash !== hashToken(refreshToken)) {
    // Possible token reuse attack — invalidate session
    user.refreshTokenHash = null;
    await user.save({ validateBeforeSave: false });
    await recordSecurityEvent({
      event: 'REFRESH_TOKEN_REUSE_DETECTED',
      req,
      actor: user,
      targetType: 'User',
      targetId: user._id,
    });
    const err = new Error('Refresh token reuse detected — session revoked');
    err.statusCode = 401;
    return next(err);
  }

  // Rotate: issue new pair
  const newAccessToken = generateAccessToken(user._id, user.role);
  const newRefreshToken = generateRefreshToken(user._id);

  user.refreshTokenHash = hashToken(newRefreshToken);
  await user.save({ validateBeforeSave: false });

  setRefreshCookie(req, res, newRefreshToken);
  res.json({ success: true, accessToken: newAccessToken, refreshToken: newRefreshToken });
};

const logout = async (req, res) => {
  clearRefreshCookie(req, res);
  if (req.user) {
    await User.findByIdAndUpdate(req.user._id, { refreshTokenHash: null });
    await recordSecurityEvent({
      event: 'LOGOUT',
      req,
      targetType: 'User',
      targetId: req.user._id,
    });
  }
  res.json({ success: true, message: 'Logged out successfully' });
};

const getMe = async (req, res) => {
  res.json({ success: true, user: req.user });
};

const listUsers = async (req, res) => {
  const users = await User.find().sort('-createdAt');
  res.json({ success: true, count: users.length, users });
};

const toggleUserStatus = async (req, res, next) => {
  const { isActive } = req.body;

  // Prevent admins from locking themselves out
  if (!isActive && String(req.params.id) === String(req.user._id)) {
    const err = new Error('You cannot deactivate your own account');
    err.statusCode = 400;
    return next(err);
  }

  const update = isActive
    ? { isActive: true }
    : { isActive: false, refreshTokenHash: null };

  const user = await User.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    return next(err);
  }

  await recordSecurityEvent({
    event: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
    req,
    targetType: 'User',
    targetId: user._id,
  });
  res.json({ success: true, user });
};

const updateUser = async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    const err = new Error('Invalid user ID');
    err.statusCode = 400;
    return next(err);
  }

  const isSelf = String(req.params.id) === String(req.user._id);
  const { name, email, role, station, isActive } = req.body;

  if (isSelf && isActive === false) {
    const err = new Error('You cannot deactivate your own account');
    err.statusCode = 400;
    return next(err);
  }
  if (isSelf && role !== undefined && role !== 'ADMIN') {
    const err = new Error('You cannot remove your own ADMIN role');
    err.statusCode = 400;
    return next(err);
  }

  const user = await User.findById(req.params.id).select('+refreshTokenHash');
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    return next(err);
  }

  const changedFields = [];
  if (name !== undefined && name !== user.name) {
    user.name = name;
    changedFields.push('name');
  }
  if (email !== undefined && email.toLowerCase() !== user.email) {
    const duplicate = await User.findOne({
      email: email.toLowerCase(),
      _id: { $ne: user._id },
    }).lean();
    if (duplicate) {
      const err = new Error('Email is already registered');
      err.statusCode = 409;
      return next(err);
    }
    user.email = email.toLowerCase();
    changedFields.push('email');
  }
  if (role !== undefined && role !== user.role) {
    user.role = role;
    changedFields.push('role');
    // Revoke existing refresh session when role changes so permissions take effect immediately
    user.refreshTokenHash = null;
  }
  if (station !== undefined && station !== (user.station || '')) {
    user.station = station;
    changedFields.push('station');
  }
  if (isActive !== undefined && isActive !== user.isActive) {
    user.isActive = isActive;
    changedFields.push('isActive');
    if (!isActive) user.refreshTokenHash = null;
  }

  await user.save();

  await recordSecurityEvent({
    event: 'USER_UPDATED',
    req,
    targetType: 'User',
    targetId: user._id,
    meta: { changedFields, role: user.role, isActive: user.isActive },
  });
  res.json({ success: true, user });
};

const resetUserPassword = async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    const err = new Error('Invalid user ID');
    err.statusCode = 400;
    return next(err);
  }

  const { newPassword } = req.body;
  const user = await User.findById(req.params.id).select('+password +refreshTokenHash');
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    return next(err);
  }

  const isSelf = String(req.params.id) === String(req.user._id);
  // Pre-save hook hashes with bcrypt cost 12; existing sessions are revoked immediately
  user.password = newPassword;
  user.refreshTokenHash = null;
  await user.save();

  if (isSelf) {
    clearRefreshCookie(req, res);
  }

  logger.info({ userId: user._id, selfReset: isSelf }, 'User password reset by admin');
  await recordSecurityEvent({
    event: 'USER_PASSWORD_RESET',
    req,
    targetType: 'User',
    targetId: user._id,
    meta: { selfReset: isSelf },
  });
  res.json({
    success: true,
    message: 'Password reset successfully. Existing sessions have been revoked.',
  });
};

module.exports = {
  register,
  login,
  refresh,
  logout,
  getMe,
  listUsers,
  toggleUserStatus,
  updateUser,
  resetUserPassword,
};
