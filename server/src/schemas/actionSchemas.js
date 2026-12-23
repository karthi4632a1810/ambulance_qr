const { z } = require('zod');
const { evidenceUrlSchema } = require('./common');

const closeIssueSchema = z.object({
  key: z.string().min(1),
  actionText: z.string().trim().min(1, 'Action text is required'),
  evidenceUrl: evidenceUrlSchema,
});

const closeActionSchema = z.object({
  issues: z.array(closeIssueSchema).min(1, 'At least one issue resolution is required'),
});

module.exports = { closeActionSchema };
