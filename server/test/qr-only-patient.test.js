const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createAuditSchema } = require('../src/schemas/auditSchemas');
const { redactAuditForRole } = require('../src/utils/privacy');
const { resolveQr } = require('../src/controllers/ambulanceController');

describe('QR-only enforcement and Patient ID preservation', () => {
  it('blocks EMT users from resolving an ambulance without a QR token', async () => {
    let capturedErr = null;
    await resolveQr(
      { params: { numberPlate: 'TN-19-BX-2772' }, query: {}, user: { role: 'EMT' } },
      {},
      (err) => { capturedErr = err; }
    );
    assert.equal(capturedErr?.statusCode, 400);
    assert.match(capturedErr.message, /QR/i);
  });

  it('preserves tripMeta.patientId in validation and returns it to non-assessor roles', () => {
    const parsed = createAuditSchema.safeParse({
      ambulanceNumberPlate: 'TN-19-BX-2772',
      templateId: '507f1f77bcf86cd799439011',
      tripMeta: { patientId: 'PT-20260101', tripType: 'EMERGENCY' },
      responses: [{ key: 'q1', value: 'YES' }],
    });
    assert.equal(parsed.success, true);
    assert.equal(parsed.data.tripMeta.patientId, 'PT-20260101');

    const sample = { tripMeta: { patientId: 'PT-20260101' } };
    assert.equal(redactAuditForRole(sample, 'ADMIN').tripMeta.patientId, 'PT-20260101');
    assert.equal(redactAuditForRole(sample, 'SUPERVISOR').tripMeta.patientId, 'PT-20260101');
    assert.equal(redactAuditForRole(sample, 'EMT').tripMeta.patientId, 'PT-20260101');
    assert.equal(redactAuditForRole(sample, 'ASSESSOR_VIEW').tripMeta.patientId, '••••••101');
  });
});
