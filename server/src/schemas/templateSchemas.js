const { z } = require('zod');

const QUESTION_TYPES = ['YESNO', 'TEXT', 'NUMBER', 'DROPDOWN', 'DATE', 'PHOTO'];
const AMBULANCE_TYPES = ['BLS', 'ALS', 'TRANSPORT'];

const questionSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1, 'Question key is required')
      .regex(/^[a-z0-9_]+$/, 'Question key must use lowercase letters, numbers, and underscores'),
    label: z.string().trim().min(1, 'Question label is required'),
    category: z.string().trim().max(60).optional().default('General'),
    type: z.enum(QUESTION_TYPES, { required_error: 'Question type is required' }),
    required: z.boolean().default(true),
    options: z
      .array(z.string().trim().min(1, 'Options cannot be empty'))
      .optional()
      .default([])
      .transform((opts) => [...new Set(opts)]),
    requiresEvidenceIfNo: z.boolean().default(false),
    order: z.number().int().default(0),
  })
  .refine(
    (q) => q.type !== 'DROPDOWN' || (q.options && q.options.length > 0),
    { message: 'DROPDOWN questions must have at least one option', path: ['options'] }
  );

const questionsArraySchema = z
  .array(questionSchema)
  .min(1, 'At least one question is required')
  .superRefine((questions, ctx) => {
    const seen = new Set();
    questions.forEach((q, idx) => {
      if (seen.has(q.key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate question key '${q.key}'`,
          path: [idx, 'key'],
        });
      }
      seen.add(q.key);
    });
  });

const createTemplateSchema = z.object({
  ambulanceType: z.enum(AMBULANCE_TYPES, { required_error: 'Ambulance type is required' }),
  name: z.string().trim().min(2, 'Template name is required'),
  version: z.number().int().positive().default(1),
  questions: questionsArraySchema,
});

const updateTemplateSchema = createTemplateSchema.partial();

const listTemplatesQuerySchema = z.object({
  ambulanceType: z.enum(AMBULANCE_TYPES).optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

module.exports = { createTemplateSchema, updateTemplateSchema, listTemplatesQuerySchema };
