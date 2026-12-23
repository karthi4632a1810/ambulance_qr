/**
 * Mask a patient identifier for minimum-necessary access (e.g., "PT-12345" -> "•••••345").
 */
const maskPatientId = (patientId) => {
  if (!patientId || typeof patientId !== 'string') return patientId;
  const trimmed = patientId.trim();
  if (trimmed.length <= 3) return '•••';
  return `${'•'.repeat(Math.min(trimmed.length - 3, 6))}${trimmed.slice(-3)}`;
};

/**
 * Clone or project an audit document so ASSESSOR_VIEW never receives raw patientId.
 */
const redactAuditForRole = (auditDoc, role) => {
  if (!auditDoc) return auditDoc;
  const obj = typeof auditDoc.toObject === 'function' ? auditDoc.toObject() : { ...auditDoc };
  if (role === 'ASSESSOR_VIEW' && obj.tripMeta?.patientId) {
    obj.tripMeta = {
      ...obj.tripMeta,
      patientId: maskPatientId(obj.tripMeta.patientId),
    };
  }
  return obj;
};

module.exports = { maskPatientId, redactAuditForRole };
