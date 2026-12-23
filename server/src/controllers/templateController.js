const ChecklistTemplate = require('../models/ChecklistTemplate');
const TripAudit = require('../models/TripAudit');
const logger = require('../utils/logger');
const { recordSecurityEvent } = require('../utils/securityLog');

const listTemplates = async (req, res) => {
  const filter = {};
  if (req.query.ambulanceType) filter.ambulanceType = req.query.ambulanceType;
  if (req.query.isActive !== undefined) filter.isActive = req.query.isActive === 'true';

  const templates = await ChecklistTemplate.find(filter)
    .populate('createdBy', 'name email')
    .sort('-createdAt');
  res.json({ success: true, count: templates.length, templates });
};

const getTemplate = async (req, res, next) => {
  const template = await ChecklistTemplate.findById(req.params.id).populate(
    'createdBy',
    'name email'
  );
  if (!template) {
    const err = new Error('Template not found');
    err.statusCode = 404;
    return next(err);
  }
  res.json({ success: true, template });
};

const getActiveTemplate = async (req, res, next) => {
  const template = await ChecklistTemplate.findOne({
    ambulanceType: req.params.ambulanceType,
    isActive: true,
  });
  if (!template) {
    const err = new Error(
      `No active template found for ambulance type ${req.params.ambulanceType}`
    );
    err.statusCode = 404;
    return next(err);
  }
  res.json({ success: true, template });
};

const createTemplate = async (req, res, next) => {
  try {
    const template = await ChecklistTemplate.create({
      ...req.body,
      createdBy: req.user._id,
    });
    logger.info({ templateId: template._id, type: template.ambulanceType }, 'Template created');
    res.status(201).json({ success: true, template });
  } catch (err) {
    // Handle duplicate version per ambulance type with a friendly message
    if (err.code === 11000) {
      const friendly = new Error('A template with this ambulance type and version already exists. Please bump the version number.');
      friendly.statusCode = 409;
      return next(friendly);
    }
    return next(err);
  }
};

const updateTemplate = async (req, res, next) => {
  const template = await ChecklistTemplate.findById(req.params.id);
  if (!template) {
    const err = new Error('Template not found');
    err.statusCode = 404;
    return next(err);
  }

  // Prevent mutating active or historically referenced templates in place
  const hasAudits = await TripAudit.exists({ templateId: template._id });
  if (template.isActive || hasAudits) {
    const err = new Error(
      'Active or previously used templates cannot be edited in place. Create a new version instead.'
    );
    err.statusCode = 409;
    return next(err);
  }

  try {
    Object.assign(template, req.body);
    await template.save();
    res.json({ success: true, template });
  } catch (err) {
    // Handle duplicate (ambulanceType, version) conflicts with a clear error
    if (err.code === 11000) {
      const friendly = new Error('A template with this ambulance type and version already exists. Please choose a higher version number.');
      friendly.statusCode = 409;
      return next(friendly);
    }
    return next(err);
  }
};

const activateTemplate = async (req, res, next) => {
  const template = await ChecklistTemplate.findById(req.params.id);
  if (!template) {
    const err = new Error('Template not found');
    err.statusCode = 404;
    return next(err);
  }

  if (template.isActive) {
    return res.json({ success: true, template });
  }

  // Record previously active template(s) so we can roll back if activation fails
  const previouslyActive = await ChecklistTemplate.find({
    ambulanceType: template.ambulanceType,
    isActive: true,
    _id: { $ne: template._id },
  }).select('_id').lean();
  const prevIds = previouslyActive.map((t) => t._id);

  if (prevIds.length > 0) {
    await ChecklistTemplate.updateMany(
      { _id: { $in: prevIds } },
      { $set: { isActive: false } }
    );
  }

  try {
    template.isActive = true;
    await template.save();
  } catch (err) {
    if (prevIds.length > 0) {
      await ChecklistTemplate.updateMany(
        { _id: { $in: prevIds } },
        { $set: { isActive: true } }
      ).catch(() => {});
    }
    return next(err);
  }

  logger.info(
    { templateId: template._id, type: template.ambulanceType },
    'Template activated'
  );
  await recordSecurityEvent({
    event: 'TEMPLATE_ACTIVATED',
    req,
    targetType: 'ChecklistTemplate',
    targetId: template._id,
    meta: { ambulanceType: template.ambulanceType, version: template.version },
  });
  res.json({ success: true, template });
};

module.exports = {
  listTemplates,
  getTemplate,
  getActiveTemplate,
  createTemplate,
  updateTemplate,
  activateTemplate,
};
