const { z } = require('zod');
const { evidenceUrlSchema } = require('./common');

const responseSchema = z.object({
  key: z.string().min(1),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  evidenceUrl: evidenceUrlSchema,
  evidenceUrls: z.array(evidenceUrlSchema.refine(Boolean, 'Empty URL not allowed')).max(5).optional(),
});

const tripMetaSchema = z.object({
  patientId: z.string().max(120).optional(),
  tripType: z.enum(['EMERGENCY', 'TRANSFER', 'ROUTINE']).default('EMERGENCY'),
  from: z.string().max(500).optional(),
  to: z.string().max(500).optional(),
  // Geoapify place_id values are base64-encoded strings that often exceed 256 characters
  fromPlaceId: z.string().max(2048).optional().nullable(),
  toPlaceId: z.string().max(2048).optional().nullable(),
  distanceKm: z.number().min(0).max(5000).optional().nullable(),
  distanceText: z.string().max(60).optional().nullable(),
  durationMinutes: z.number().min(0).max(10000).optional().nullable(),
  durationText: z.string().max(60).optional().nullable(),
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
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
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
