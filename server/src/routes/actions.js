const { Router } = require('express');
const {
  listOpenActions,
  assignIssue,
  updateIssueProgress,
  closeAction,
  getActionByAudit,
} = require('../controllers/actionController');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/roles');
const { validate } = require('../middleware/validate');
const {
  closeActionSchema,
  assignIssueSchema,
  progressIssueSchema,
} = require('../schemas/actionSchemas');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();

router.use(protect);

router.get('/open', authorize('SUPERVISOR', 'ADMIN'), asyncHandler(listOpenActions));
router.get('/audit/:auditId', authorize('SUPERVISOR', 'ADMIN'), asyncHandler(getActionByAudit));
router.patch(
  '/:auditId/issues/:key/assign',
  authorize('SUPERVISOR', 'ADMIN'),
  validate(assignIssueSchema),
  asyncHandler(assignIssue)
);
router.patch(
  '/:auditId/issues/:key/progress',
  authorize('EMT', 'SUPERVISOR', 'ADMIN'),
  validate(progressIssueSchema),
  asyncHandler(updateIssueProgress)
);
router.put(
  '/:auditId/close',
  authorize('SUPERVISOR', 'ADMIN'),
  validate(closeActionSchema),
  asyncHandler(closeAction)
);

module.exports = router;
