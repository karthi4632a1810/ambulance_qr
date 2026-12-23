/**
 * Zod validation middleware.
 * Validates req.body against the given schema.
 * On success, replaces req.body with the parsed (and transformed) data.
 */
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const errors = result.error.errors.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return res.status(400).json({ success: false, message: 'Validation failed', errors });
  }
  req.body = result.data;
  next();
};

/**
 * Validates req.query against the given Zod schema to prevent NoSQL operator
 * injection (e.g. "?status[$ne]=CLOSED") and malformed array/type crashes.
 */
const validateQuery = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.query);
  if (!result.success) {
    const errors = result.error.errors.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return res.status(400).json({ success: false, message: 'Invalid query parameters', errors });
  }
  req.query = result.data;
  next();
};

module.exports = { validate, validateQuery };
