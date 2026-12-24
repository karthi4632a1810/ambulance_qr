const { z } = require('zod');
const { evidenceUrlSchema } = require('./common');

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

const closeIssueSchema = z.object({
  key: z.string().min(1),
  actionText: z.string().trim().min(1, 'Action text is required').max(2000),
  evidenceUrl: evidenceUrlSchema,
  note: z.string().trim().max(1000).optional(),
});

const closeActionSchema = z.object({
  issues: z.array(closeIssueSchema).min(1, 'At least one issue resolution is required'),
});

const assignIssueSchema = z.object({
  assignedTo: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid assignee user ID').optional().nullable(),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid due date')
    .optional()
    .nullable(),
  note: z.string().trim().max(1000).optional(),
});

const progressIssueSchema = z.object({
  status: z.enum(['IN_PROGRESS', 'PENDING_VERIFICATION']).default('IN_PROGRESS'),
  actionText: z.string().trim().max(2000).optional(),
  evidenceUrl: evidenceUrlSchema,
  note: z.string().trim().max(1000).optional(),
});

module.exports = {
  closeActionSchema,
  assignIssueSchema,
  progressIssueSchema,
  PRIORITIES,
};
