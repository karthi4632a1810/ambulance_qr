const { Router } = require('express');
const {
  listAmbulances,
  getAmbulance,
  createAmbulance,
  updateAmbulance,
  deleteAmbulance,
  getQr,
  rotateQr,
} = require('../controllers/ambulanceController');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/roles');
const { validate, validateQuery } = require('../middleware/validate');
const {
  ambulanceSchema,
  updateAmbulanceSchema,
  listAmbulancesQuerySchema,
  rotateQrSchema,
} = require('../schemas/ambulanceSchemas');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.use(protect);

router.get('/', validateQuery(listAmbulancesQuerySchema), asyncHandler(listAmbulances));
router.get('/:id', asyncHandler(getAmbulance));
router.post('/', authorize('ADMIN'), validate(ambulanceSchema), asyncHandler(createAmbulance));
router.put('/:id', authorize('ADMIN'), validate(updateAmbulanceSchema), asyncHandler(updateAmbulance));
router.delete('/:id', authorize('ADMIN'), asyncHandler(deleteAmbulance));
router.get('/:id/qr', authorize('ADMIN'), asyncHandler(getQr));
router.post('/:id/rotate-qr', authorize('ADMIN'), validate(rotateQrSchema), asyncHandler(rotateQr));

module.exports = router;
