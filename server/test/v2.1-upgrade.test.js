const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  calcCompliance,
  validateResponseForQuestion,
  buildCqiAnalytics,
  formatReportDate,
} = require('../src/services/complianceService');
const { extractFilenameFromUploadUrl } = require('../src/services/evidenceService');
const { isIssueOverdue } = require('../src/controllers/actionController');
const { assignIssueSchema, progressIssueSchema } = require('../src/schemas/actionSchemas');
const { rotateQrSchema } = require('../src/schemas/ambulanceSchemas');
const { createAuditSchema } = require('../src/schemas/auditSchemas');
const requestId = require('../src/middleware/requestId');
const Evidence = require('../src/models/Evidence');
const TripAudit = require('../src/models/TripAudit');
const CorrectiveAction = require('../src/models/CorrectiveAction');
const Ambulance = require('../src/models/Ambulance');

describe('Centralized compliance & YES/NO/NA rules', () => {
  it('excludes NA from compliance denominator and handles all-NA safely', () => {
    const qs = [
      { key: 'a', type: 'YESNO' },
      { key: 'b', type: 'YESNO' },
      { key: 'c', type: 'YESNO' },
    ];
    const mixed = calcCompliance(qs, [
      { key: 'a', value: 'YES' },
      { key: 'b', value: 'NA' },
      { key: 'c', value: 'NO' },
    ]);
    assert.equal(mixed.applicableCount, 2);
    assert.equal(mixed.complianceScore, 50);
    assert.deepEqual(mixed.nonCompliantKeys, ['c']);

    const allNa = calcCompliance(qs, [
      { key: 'a', value: 'NA' },
      { key: 'b', value: 'NA' },
      { key: 'c', value: 'NA' },
    ]);
    assert.equal(allNa.complianceScore, 100);
    assert.equal(allNa.nonComplianceCount, 0);
  });

  it('enforces requiresEvidenceIfNo on NO answers and validates TEXT/NUMBER limits', () => {
    const flagged = {
      key: 'o2',
      label: 'Oxygen OK?',
      type: 'YESNO',
      required: true,
      requiresEvidenceIfNo: true,
    };
    assert.ok(validateResponseForQuestion(flagged, { key: 'o2', value: 'NO', evidenceUrl: null }));
    assert.equal(validateResponseForQuestion(flagged, { key: 'o2', value: 'NO', evidenceUrl: '/uploads/ev.jpg' }), null);
    assert.equal(validateResponseForQuestion(flagged, { key: 'o2', value: 'YES', evidenceUrl: null }), null);
    assert.equal(validateResponseForQuestion(flagged, { key: 'o2', value: 'NA', evidenceUrl: null }), null);

    assert.ok(
      validateResponseForQuestion(
        { key: 't', label: 'Notes', type: 'TEXT', required: false },
        { key: 't', value: 'x'.repeat(2001) }
      )
    );
    assert.ok(
      validateResponseForQuestion(
        { key: 'n', label: 'Mileage', type: 'NUMBER', required: true },
        { key: 'n', value: Infinity }
      )
    );
  });

  it('builds category-wise compliance and repeated issues ranking', () => {
    const analytics = buildCqiAnalytics([
      {
        ambulanceNumberPlate: 'AMB-1',
        ambulanceType: 'BLS',
        complianceScore: 50,
        status: 'NEED_ACTION',
        responses: [
          { key: 'o2', questionLabel: 'Oxygen OK', category: 'Equipment', value: 'NO' },
          { key: 'tyre', questionLabel: 'Tyres OK', category: 'Vehicle', value: 'YES' },
        ],
      },
      {
        ambulanceNumberPlate: 'AMB-1',
        ambulanceType: 'BLS',
        complianceScore: 50,
        status: 'CLOSED',
        responses: [
          { key: 'o2', questionLabel: 'Oxygen OK', category: 'Equipment', value: 'NO' },
          { key: 'tyre', questionLabel: 'Tyres OK', category: 'Vehicle', value: 'YES' },
        ],
      },
    ]);
    assert.equal(analytics.summary[0].avgScore, 50);
    assert.equal(analytics.summary[0].needAction, 1);
    assert.equal(analytics.summary[0].closed, 1);
    assert.equal(analytics.categoryBreakdown[0].category, 'Equipment');
    assert.equal(analytics.categoryBreakdown[0].complianceScore, 0);
    assert.equal(analytics.repeatedIssues[0].key, 'o2');
    assert.equal(analytics.repeatedIssues[0].count, 2);
  });

  it('formats report dates deterministically in Asia/Kolkata', () => {
    const formatted = formatReportDate('2026-01-15T00:00:00.000Z', 'Asia/Kolkata');
    assert.ok(formatted.includes('05:30'), `Expected IST +05:30 offset in: ${formatted}`);
  });
});

describe('Evidence metadata, QR history, action workflow & immutability', () => {
  it('blocks traversal in extractFilenameFromUploadUrl', () => {
    assert.equal(extractFilenameFromUploadUrl('/uploads/safe-1.jpg'), 'safe-1.jpg');
    assert.equal(extractFilenameFromUploadUrl('/uploads/../secret'), null);
    assert.equal(extractFilenameFromUploadUrl('/uploads/a/b.jpg'), null);
    assert.equal(extractFilenameFromUploadUrl('https://evil.com/a.jpg'), null);
  });

  it('defines Evidence, QR rotation history, and enhanced CorrectiveAction schemas', () => {
    assert.ok(Evidence.schema.path('uploadedBy'));
    assert.ok(Evidence.schema.path('sha256'));
    assert.ok(Ambulance.schema.path('qrRotationHistory'));
    assert.ok(Ambulance.schema.path('lastQrRotatedBy'));
    assert.ok(CorrectiveAction.schema.path('ambulanceNumberPlate'));
    assert.ok(TripAudit.schema.indexes().some(([spec, opts]) => spec.idempotencyKey === 1 && opts.unique && opts.sparse));
    assert.equal(rotateQrSchema.safeParse({ reason: 'Damaged sticker' }).success, true);
    assert.equal(assignIssueSchema.safeParse({ priority: 'HIGH', dueDate: '2026-12-30' }).success, true);
    assert.equal(progressIssueSchema.safeParse({ status: 'PENDING_VERIFICATION', actionText: 'Replaced' }).success, true);
    assert.equal(
      createAuditSchema.safeParse({
        ambulanceNumberPlate: 'TN-19-BZ-1980',
        templateId: '507f1f77bcf86cd799439011',
        idempotencyKey: '12345678-abcd-1234-abcd-1234567890ab',
        responses: [{ key: 'p', evidenceUrls: ['/uploads/a.jpg', '/uploads/b.png'] }],
      }).success,
      true
    );
  });

  it('detects overdue corrective actions accurately', () => {
    assert.equal(
      isIssueOverdue({ status: 'OPEN', dueDate: new Date(Date.now() - 86_400_000) }),
      true
    );
    assert.equal(
      isIssueOverdue({ status: 'CLOSED', dueDate: new Date(Date.now() - 86_400_000) }),
      false
    );
    assert.equal(
      isIssueOverdue({ status: 'IN_PROGRESS', dueDate: new Date(Date.now() + 86_400_000) }),
      false
    );
  });

  it('blocks immutable field mutations and unauthorized deletes on TripAudit', async () => {
    const fakeQuery = (update, opts = {}) => ({
      getUpdate: () => update,
      getOptions: () => opts,
    });

    const updateHooks = TripAudit.schema.s.hooks._pres.get('findOneAndUpdate');
    assert.ok(updateHooks && updateHooks.length > 0);
    const fn = updateHooks[updateHooks.length - 1].fn;

    const blockedErr = await new Promise((resolve) =>
      fn.call(fakeQuery({ $set: { complianceScore: 100 } }), resolve)
    );
    assert.equal(blockedErr?.statusCode, 409);

    const allowedErr = await new Promise((resolve) =>
      fn.call(fakeQuery({ $set: { status: 'CLOSED' } }), resolve)
    );
    assert.equal(allowedErr, undefined);

    const deleteHooks = TripAudit.schema.s.hooks._pres.get('findOneAndDelete');
    const delFn = deleteHooks[deleteHooks.length - 1].fn;
    const delBlocked = await new Promise((resolve) => delFn.call(fakeQuery({}, {}), resolve));
    assert.equal(delBlocked?.statusCode, 409);
    const delAllowed = await new Promise((resolve) =>
      delFn.call(fakeQuery({}, { allowRollbackDelete: true }), resolve)
    );
    assert.equal(delAllowed, undefined);
  });
});

describe('Request correlation ID middleware', () => {
  it('reuses safe incoming X-Request-Id and replaces unsafe values', () => {
    const run = (incoming) => {
      const headers = {};
      const listeners = {};
      const req = {
        headers: incoming ? { 'x-request-id': incoming } : {},
        method: 'GET',
        originalUrl: '/api/audits?secret=123',
      };
      const res = {
        statusCode: 200,
        setHeader(k, v) { headers[k] = v; },
        on(evt, cb) { listeners[evt] = cb; },
      };
      let nextCalled = false;
      requestId(req, res, () => { nextCalled = true; });
      return { req, headers, nextCalled };
    };

    const good = run('req-12345678');
    assert.equal(good.nextCalled, true);
    assert.equal(good.headers['X-Request-Id'], 'req-12345678');

    const bad = run('bad\r\nheader');
    assert.notEqual(bad.headers['X-Request-Id'], 'bad\r\nheader');
    assert.ok(bad.headers['X-Request-Id'].length >= 16);
  });
});
