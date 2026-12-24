const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { autocomplete, reverseGeocode, distanceMatrix } = require('../controllers/mapsController');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/roles');
const { validate } = require('../middleware/validate');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

const mapsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 60 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many location lookup requests — please slow down.' },
});

const coordsSchema = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  })
  .optional()
  .nullable();

const distanceSchema = z.object({
  origin: z.string().trim().max(500).optional(),
  destination: z.string().trim().max(500).optional(),
  originPlaceId: z.string().trim().max(2048).optional().nullable(),
  destinationPlaceId: z.string().trim().max(2048).optional().nullable(),
  originCoords: coordsSchema,
  destinationCoords: coordsSchema,
});

router.use(protect);
router.use(authorize('EMT', 'SUPERVISOR', 'ADMIN'));
router.use(mapsLimiter);

router.get('/autocomplete', asyncHandler(autocomplete));
router.get('/reverse-geocode', asyncHandler(reverseGeocode));
router.post('/distance', validate(distanceSchema), asyncHandler(distanceMatrix));

module.exports = router;
