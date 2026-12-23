const { Router } = require('express');
const {
  listTemplates,
  getTemplate,
  getActiveTemplate,
  createTemplate,
  updateTemplate,
  activateTemplate,
} = require('../controllers/templateController');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/roles');
const { validate, validateQuery } = require('../middleware/validate');
const {
  createTemplateSchema,
  updateTemplateSchema,
  listTemplatesQuerySchema,
} = require('../schemas/templateSchemas');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.use(protect);

router.get('/', validateQuery(listTemplatesQuerySchema), asyncHandler(listTemplates));
router.get('/active/:ambulanceType', asyncHandler(getActiveTemplate));
router.get('/:id', asyncHandler(getTemplate));
router.post('/', authorize('ADMIN'), validate(createTemplateSchema), asyncHandler(createTemplate));
router.put('/:id', authorize('ADMIN'), validate(updateTemplateSchema), asyncHandler(updateTemplate));
router.post('/:id/activate', authorize('ADMIN'), asyncHandler(activateTemplate));

module.exports = router;
