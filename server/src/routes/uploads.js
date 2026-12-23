const { Router } = require('express');
const { uploadEvidence, getEvidence } = require('../controllers/uploadController');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/roles');
const upload = require('../middleware/upload');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.use(protect);

router.post(
  '/evidence',
  authorize('EMT', 'SUPERVISOR', 'ADMIN'),
  upload.single('evidence'),
  asyncHandler(uploadEvidence)
);

router.get(
  '/:filename',
  authorize('EMT', 'SUPERVISOR', 'ADMIN', 'ASSESSOR_VIEW'),
  asyncHandler(getEvidence)
);

module.exports = router;
