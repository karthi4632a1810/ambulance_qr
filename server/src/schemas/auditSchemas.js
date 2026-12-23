const { z } = require('zod');
const { evidenceUrlSchema } = require('./common');

const responseSchema = z.object({
  key: z.string().min(1),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  evidenceUrl: evidenceUrlSchema,
});

const tripMetaSchema = z.object({
  patientId: z.string().optional(),
  tripType: z.enum(['EMERGENCY', 'TRANSFER', 'ROUTINE']).default('EMERGENCY'),
  from: z.string().optional(),
  to: z.string().optional(),
});

const geoSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const createAuditSchema = z.object({
  ambulanceNumberPlate: z
    .string()
    .trim()
    .min(1, 'Ambulance number plate is required')
    .transform((v) => v.toUpperCase()),
  templateId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid template ID'),
  tripMeta: tripMetaSchema.optional(),
  responses: z.array(responseSchema).min(1, 'At least one response is required'),
  geo: geoSchema.optional().nullable(),
});

const listAuditsQuerySchema = z.object({
  numberPlate: z.string().trim().max(40).optional(),
  status: z.enum(['SUBMITTED', 'NEED_ACTION', 'CLOSED']).optional(),
  emtUserId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid emtUserId').optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  page: z.string().regex(/^\d+$/).optional(),
  limit: z.string().regex(/^\d+$/).optional(),
});

module.exports = { createAuditSchema, listAuditsQuerySchema };
