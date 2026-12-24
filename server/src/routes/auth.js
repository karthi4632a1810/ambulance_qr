const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const {
  register,
  login,
  refresh,
  logout,
  getMe,
  listUsers,
  toggleUserStatus,
  updateUser,
  resetUserPassword,
} = require('../controllers/authController');
const { protect, protectOptional } = require('../middleware/auth');
const { authorize } = require('../middleware/roles');
const { validate } = require('../middleware/validate');
const {
  registerSchema,
  loginSchema,
  refreshSchema,
  toggleUserStatusSchema,
  updateUserSchema,
  resetUserPasswordSchema,
} = require('../schemas/authSchemas');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

// Stricter rate limit on credential/token endpoints to blunt brute-force attempts
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 20 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts — please try again later.' },
});

// First admin seed OR admin-only registration
router.post('/register', authLimiter, protectOptional, validate(registerSchema), asyncHandler(register));
router.post('/login', authLimiter, validate(loginSchema), asyncHandler(login));
router.post('/refresh', authLimiter, validate(refreshSchema), asyncHandler(refresh));
router.post('/logout', protect, asyncHandler(logout));
router.get('/me', protect, asyncHandler(getMe));
router.get('/users', protect, authorize('ADMIN'), asyncHandler(listUsers));
router.patch(
  '/users/:id/status',
  protect,
  authorize('ADMIN'),
  validate(toggleUserStatusSchema),
  asyncHandler(toggleUserStatus)
);
router.patch(
  '/users/:id',
  protect,
  authorize('ADMIN'),
  validate(updateUserSchema),
  asyncHandler(updateUser)
);
router.patch(
  '/users/:id/password',
  protect,
  authorize('ADMIN'),
  validate(resetUserPasswordSchema),
  asyncHandler(resetUserPassword)
);

module.exports = router;
