const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');

const { createAuditSchema, listAuditsQuerySchema } = require('../src/schemas/auditSchemas');
const { closeActionSchema } = require('../src/schemas/actionSchemas');
const { listAmbulancesQuerySchema } = require('../src/schemas/ambulanceSchemas');
const { createTemplateSchema, listTemplatesQuerySchema } = require('../src/schemas/templateSchemas');
const { registerSchema, toggleUserStatusSchema } = require('../src/schemas/authSchemas');
const { validateQuery } = require('../src/middleware/validate');
const { hasValidImageSignature } = require('../src/controllers/uploadController');
const { validateResponseForQuestion, calcCompliance } = require('../src/controllers/auditController');
const { escapeHtml, sanitizeExcelCell, buildFilter, buildReportHtml } = require('../src/controllers/reportController');
const { buildQrUrl } = require('../src/controllers/ambulanceController');
const { parseDateParam, escapeRegex } = require('../src/utils/dateUtils');
const { maskPatientId, redactAuditForRole } = require('../src/utils/privacy');
const {
  validateJwtConfig,
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  generateSecureToken,
  encryptQrToken,
  decryptQrToken,
} = require('../src/utils/tokenUtils');
const User = require('../src/models/User');
const Ambulance = require('../src/models/Ambulance');
const ChecklistTemplate = require('../src/models/ChecklistTemplate');
const CorrectiveAction = require('../src/models/CorrectiveAction');
const TripAudit = require('../src/models/TripAudit');
const SecurityLog = require('../src/models/SecurityLog');

describe('Evidence URL & schema validation (B-01, B-02, B-10)', () => {
  it('accepts safe relative /uploads paths and https URLs', () => {
    for (const good of [
      '/uploads/550e8400-e29b-41d4-a716-446655440000.jpg',
      '/uploads/sample_1.png',
      '/uploads/sample.webp',
      'https://cdn.example.com/photo.jpg',
      null,
      undefined,
    ]) {
      const res = createAuditSchema.safeParse({
        ambulanceNumberPlate: 'TN-19-BZ-1980',
        templateId: '507f1f77bcf86cd799439011',
        responses: [{ key: 'photo_q', value: null, evidenceUrl: good }],
      });
      assert.equal(res.success, true, `Expected valid evidenceUrl: ${good}`);
    }
  });

  it('rejects traversal, protocol-relative, and dangerous URI schemes', () => {
    for (const bad of [
      '/uploads/../.env',
      '/uploads/a.svg',
      '/uploads/sub/a.jpg',
      'javascript:alert(1)',
      'data:image/png;base64,abc',
      '//evil.com/uploads/a.jpg',
      '',
    ]) {
      const res = createAuditSchema.safeParse({
        ambulanceNumberPlate: 'TN-19-BZ-1980',
        templateId: '507f1f77bcf86cd799439011',
        responses: [{ key: 'photo_q', value: null, evidenceUrl: bad }],
      });
      assert.equal(res.success, false, `Expected invalid evidenceUrl: ${bad}`);
    }
  });

  it('trims actionText and rejects whitespace-only resolution text', () => {
    assert.equal(
      closeActionSchema.safeParse({
        issues: [{ key: 'k', actionText: '   ', evidenceUrl: null }],
      }).success,
      false
    );
    assert.equal(
      closeActionSchema.safeParse({
        issues: [{ key: 'k', actionText: 'Replaced cylinder', evidenceUrl: '/uploads/fix.jpg' }],
      }).success,
      true
    );
  });

  it('validates PHOTO, YESNO, DROPDOWN, NUMBER, and DATE responses', () => {
    assert.ok(validateResponseForQuestion({ key: 'p', label: 'Photo', type: 'PHOTO', required: true }, { key: 'p', value: null, evidenceUrl: null }));
    assert.equal(validateResponseForQuestion({ key: 'p', label: 'Photo', type: 'PHOTO', required: true }, { key: 'p', value: null, evidenceUrl: '/uploads/p.jpg' }), null);
    assert.ok(validateResponseForQuestion({ key: 'y', label: 'O2', type: 'YESNO', required: true }, { key: 'y', value: 'MAYBE' }));
    assert.equal(validateResponseForQuestion({ key: 'y', label: 'O2', type: 'YESNO', required: true }, { key: 'y', value: 'NO' }), null);
    assert.ok(validateResponseForQuestion({ key: 'd', label: 'Fuel', type: 'DROPDOWN', required: true, options: ['Full', 'Half'] }, { key: 'd', value: 'Empty' }));
    assert.ok(validateResponseForQuestion({ key: 'n', label: 'Km', type: 'NUMBER', required: true }, { key: 'n', value: 'abc' }));
    assert.equal(validateResponseForQuestion({ key: 'n', label: 'Km', type: 'NUMBER', required: true }, { key: 'n', value: '123' }), null);
    assert.ok(validateResponseForQuestion({ key: 'dt', label: 'Date', type: 'DATE', required: true }, { key: 'dt', value: 'invalid' }));
    assert.equal(validateResponseForQuestion({ key: 'dt', label: 'Date', type: 'DATE', required: true }, { key: 'dt', value: '2026-12-23' }), null);
  });

  it('computes compliance score accurately from YESNO questions', () => {
    const qs = [
      { key: 'a', type: 'YESNO' },
      { key: 'b', type: 'YESNO' },
      { key: 'c', type: 'YESNO' },
      { key: 'd', type: 'TEXT' },
    ];
    const result = calcCompliance(qs, [
      { key: 'a', value: 'YES' },
      { key: 'b', value: 'NO' },
      { key: 'c', value: 'YES' },
      { key: 'd', value: 'ok' },
    ]);
    assert.equal(result.complianceScore, 67);
    assert.equal(result.nonComplianceCount, 1);
    assert.deepEqual(result.nonCompliantKeys, ['b']);
  });
});

describe('Upload magic-byte verification (B-13)', () => {
  it('accepts real JPEG/PNG/WebP headers and rejects disguised SVG/HTML', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambuqr-upload-test-'));
    try {
      const jpg = path.join(dir, 'a.jpg');
      const png = path.join(dir, 'a.png');
      const webp = path.join(dir, 'a.webp');
      const fake = path.join(dir, 'fake.jpg');
      fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
      fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]));
      fs.writeFileSync(webp, Buffer.from('RIFF1234WEBP'));
      fs.writeFileSync(fake, Buffer.from('<svg onload=alert(1)>'));

      assert.equal(hasValidImageSignature(jpg), true);
      assert.equal(hasValidImageSignature(png), true);
      assert.equal(hasValidImageSignature(webp), true);
      assert.equal(hasValidImageSignature(fake), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Query validation & NoSQL injection protection (S-05, B-09)', () => {
  const execQueryMiddleware = (schema, query) => {
    const out = { next: false, status: null };
    const req = { query };
    const res = {
      status(c) {
        out.status = c;
        return this;
      },
      json() {
        return this;
      },
    };
    validateQuery(schema)(req, res, () => {
      out.next = true;
    });
    return out;
  };

  it('rejects MongoDB operator objects and unexpected arrays', () => {
    assert.equal(execQueryMiddleware(listAuditsQuerySchema, { status: { $ne: 'CLOSED' } }).status, 400);
    assert.equal(execQueryMiddleware(listAuditsQuerySchema, { numberPlate: ['a'] }).status, 400);
    assert.equal(execQueryMiddleware(listAmbulancesQuerySchema, { type: { $gt: '' } }).status, 400);
    assert.equal(execQueryMiddleware(listTemplatesQuerySchema, { isActive: 'maybe' }).status, 400);
    assert.equal(execQueryMiddleware(listAuditsQuerySchema, { status: 'CLOSED', page: '1' }).next, true);
  });

  it('normalizes date-only UTC end-of-day and escapes regex metacharacters', () => {
    assert.equal(parseDateParam('2026-02-10', true).toISOString(), '2026-02-10T23:59:59.999Z');
    assert.equal(escapeRegex('TN-(19).*'), 'TN-\\(19\\)\\.\\*');
  });
});

describe('Reports escaping & Excel safety (S-02, S-06, B-09, B-18)', () => {
  it('escapes HTML and neutralizes Excel formula prefixes', () => {
    assert.equal(escapeHtml('<script>"x"&</script>'), '&lt;script&gt;&quot;x&quot;&amp;&lt;/script&gt;');
    assert.equal(sanitizeExcelCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(sanitizeExcelCell('+1+1'), "'+1+1");
    assert.equal(sanitizeExcelCell('@cmd'), "'@cmd");
    assert.equal(sanitizeExcelCell('Safe Text'), 'Safe Text');
  });

  it('builds safe filters and renders escaped HTML with truncation notice', () => {
    const filter = buildFilter({ numberPlate: 'tn-19-bz-1980', status: 'NEED_ACTION', to: '2026-01-31' });
    assert.equal(filter.ambulanceNumberPlate, 'TN-19-BZ-1980');
    assert.equal(filter.submittedAt.$lte.toISOString(), '2026-01-31T23:59:59.999Z');
    assert.throws(() => buildFilter({ numberPlate: ['a'] }), /Invalid numberPlate/);
    assert.throws(() => buildFilter({ status: { $ne: 'CLOSED' } }), /Invalid status/);

    const audits = Array.from({ length: 205 }, () => ({
      ambulanceNumberPlate: '<b>PLATE</b>',
      emtUserId: { name: '<script>alert(1)</script>' },
      complianceScore: 80,
      nonComplianceCount: 1,
      status: 'NEED_ACTION',
      submittedAt: new Date('2026-01-15T10:00:00Z'),
    }));
    const html = buildReportHtml([], audits, { numberPlate: '<img src=x onerror=1>' });
    assert.equal(html.includes('<script>alert(1)</script>'), false);
    assert.equal(html.includes('<img src=x onerror=1>'), false);
    assert.equal(html.includes('Showing the most recent 200 of 205 records'), true);
  });
});

describe('Auth, JWT, QR encryption & privacy (B-03, B-05, B-15, S-10)', () => {
  it('enforces strong distinct secrets and strict token type/issuer checks', () => {
    const prevEnv = { ...process.env };
    try {
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = 'same';
      process.env.JWT_REFRESH_SECRET = 'same';
      assert.throws(() => validateJwtConfig(), /distinct/);

      process.env.JWT_SECRET = 'short-access';
      process.env.JWT_REFRESH_SECRET = 'short-refresh';
      assert.throws(() => validateJwtConfig(), /32 characters/);

      process.env.JWT_SECRET = 'access-secret-value-at-least-32-characters-long-1';
      process.env.JWT_REFRESH_SECRET = 'refresh-secret-value-at-least-32-characters-long-2';
      validateJwtConfig();

      const access = generateAccessToken('507f1f77bcf86cd799439011', 'ADMIN');
      const refresh = generateRefreshToken('507f1f77bcf86cd799439011');
      assert.equal(verifyAccessToken(access).type, 'access');
      assert.equal(verifyRefreshToken(refresh).type, 'refresh');
      assert.throws(() => verifyAccessToken(refresh));
      assert.throws(() => verifyRefreshToken(access));

      const untyped = jwt.sign({ id: '507f1f77bcf86cd799439011' }, process.env.JWT_SECRET, {
        issuer: 'ambulance-qr-api',
      });
      assert.throws(() => verifyAccessToken(untyped), /Invalid token type/);

      const raw = generateSecureToken();
      const enc = encryptQrToken(raw);
      assert.notEqual(enc, raw);
      assert.equal(decryptQrToken(enc), raw);
      assert.equal(decryptQrToken('tampered'), null);
      assert.ok(buildQrUrl('TN-19-BZ-1980', raw).includes('/login?returnTo='));
    } finally {
      process.env = prevEnv;
    }
  });

  it('validates user status toggles, registration password length, and duplicate template keys', () => {
    assert.equal(toggleUserStatusSchema.safeParse({ isActive: 'true' }).success, false);
    assert.equal(toggleUserStatusSchema.safeParse({ isActive: true }).success, true);
    assert.equal(registerSchema.safeParse({ name: 'Al', email: 'a@b.com', password: 'short', role: 'EMT' }).success, false);
    assert.equal(
      createTemplateSchema.safeParse({
        ambulanceType: 'BLS',
        name: 'Dup',
        version: 1,
        questions: [
          { key: 'o2', label: 'A', type: 'YESNO' },
          { key: 'o2', label: 'B', type: 'YESNO' },
        ],
      }).success,
      false
    );
  });

  it('masks patientId for ASSESSOR_VIEW only', () => {
    assert.equal(maskPatientId('PT-12345'), '•••••345');
    assert.equal(redactAuditForRole({ tripMeta: { patientId: 'PT-98765' } }, 'ASSESSOR_VIEW').tripMeta.patientId, '•••••765');
    assert.equal(redactAuditForRole({ tripMeta: { patientId: 'PT-98765' } }, 'ADMIN').tripMeta.patientId, 'PT-98765');
  });
});

describe('Mongoose schema constraints & indexes', () => {
  it('enforces password select:false, partial unique active template, and aligned TripAudit indexes', () => {
    assert.equal(User.schema.path('password').options.select, false);
    assert.equal(Ambulance.schema.path('numberPlate').options.index, undefined);
    assert.equal(CorrectiveAction.schema.path('tripAuditId').options.index, undefined);
    assert.ok(SecurityLog.schema.path('event'));

    const tplIndexes = ChecklistTemplate.schema.indexes();
    assert.ok(
      tplIndexes.some(
        ([spec, opts]) =>
          spec.ambulanceType === 1 &&
          opts.unique === true &&
          opts.partialFilterExpression?.isActive === true
      )
    );

    const auditIndexes = TripAudit.schema.indexes();
    assert.ok(auditIndexes.some(([spec]) => spec.submittedAt === -1));
    assert.ok(auditIndexes.some(([spec]) => spec.status === 1 && spec.submittedAt === -1));
  });
});
