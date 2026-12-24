const { z } = require('zod');

const ROLES = ['EMT', 'SUPERVISOR', 'ADMIN', 'ASSESSOR_VIEW'];

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(ROLES, { required_error: 'Role is required' }),
  station: z.string().trim().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required').optional(),
});

const toggleUserStatusSchema = z.object({
  isActive: z.boolean({ required_error: 'isActive boolean is required' }),
});

const updateUserSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60).optional(),
    email: z.string().trim().email('Invalid email address').toLowerCase().optional(),
    role: z.enum(ROLES).optional(),
    station: z.string().trim().max(100).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

const resetUserPasswordSchema = z
  .object({
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be at most 128 characters'),
  })
  .strict();

module.exports = {
  registerSchema,
  loginSchema,
  refreshSchema,
  toggleUserStatusSchema,
  updateUserSchema,
  resetUserPasswordSchema,
};
