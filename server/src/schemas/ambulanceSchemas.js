const { z } = require('zod');

const TYPES = ['BLS', 'ALS', 'TRANSPORT'];

const ambulanceSchema = z.object({
  numberPlate: z
    .string()
    .min(1, 'Number plate is required')
    .transform((v) => v.toUpperCase()),
  type: z.enum(TYPES, { required_error: 'Ambulance type is required' }),
  station: z.string().optional(),
  isActive: z.boolean().optional(),
});

const updateAmbulanceSchema = ambulanceSchema.partial();

const listAmbulancesQuerySchema = z.object({
  isActive: z.enum(['true', 'false']).optional(),
  type: z.enum(TYPES).optional(),
});

const rotateQrSchema = z.object({
  reason: z.string().trim().max(240).optional().default(''),
});

module.exports = {
  ambulanceSchema,
  updateAmbulanceSchema,
  listAmbulancesQuerySchema,
  rotateQrSchema,
};
