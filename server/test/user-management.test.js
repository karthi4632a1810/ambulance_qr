const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  updateUserSchema,
  resetUserPasswordSchema,
} = require('../src/schemas/authSchemas');
const { updateUser, resetUserPassword } = require('../src/controllers/authController');
const User = require('../src/models/User');

describe('Admin user edit & write-only password reset', () => {
  it('validates updateUserSchema strictly and rejects password injection', () => {
    const ok = updateUserSchema.safeParse({
      name: '  Updated EMT  ',
      email: '  EMT@MAPIMS.EDU.IN ',
      role: 'SUPERVISOR',
      station: 'HQ',
      isActive: true,
    });
    assert.equal(ok.success, true);
    assert.equal(ok.data.name, 'Updated EMT');
    assert.equal(ok.data.email, 'emt@mapims.edu.in');

    // Empty body rejected
    assert.equal(updateUserSchema.safeParse({}).success, false);

    // password / refreshTokenHash rejected on profile update endpoint
    assert.equal(updateUserSchema.safeParse({ password: 'NewPassword123' }).success, false);
    assert.equal(updateUserSchema.safeParse({ refreshTokenHash: 'abc' }).success, false);
  });

  it('validates resetUserPasswordSchema length limits', () => {
    assert.equal(resetUserPasswordSchema.safeParse({ newPassword: 'short' }).success, false);
    assert.equal(resetUserPasswordSchema.safeParse({ newPassword: 'a'.repeat(129) }).success, false);
    assert.equal(resetUserPasswordSchema.safeParse({ newPassword: 'StrongPassword#1' }).success, true);
    assert.equal(
      resetUserPasswordSchema.safeParse({ newPassword: 'StrongPassword#1', extra: true }).success,
      false
    );
  });

  it('blocks admin self-demotion and self-deactivation and invalid IDs', async () => {
    const selfId = '507f1f77bcf86cd799439011';
    const nextCalls = [];
    const next = (err) => nextCalls.push(err);

    await updateUser(
      { params: { id: 'not-an-id' }, user: { _id: selfId }, body: { name: 'Test' } },
      {},
      next
    );
    assert.equal(nextCalls[0]?.statusCode, 400);

    nextCalls.length = 0;
    await updateUser(
      { params: { id: selfId }, user: { _id: selfId }, body: { role: 'EMT' } },
      {},
      next
    );
    assert.equal(nextCalls[0]?.statusCode, 400);
    assert.match(nextCalls[0].message, /ADMIN/);

    nextCalls.length = 0;
    await updateUser(
      { params: { id: selfId }, user: { _id: selfId }, body: { isActive: false } },
      {},
      next
    );
    assert.equal(nextCalls[0]?.statusCode, 400);
    assert.match(nextCalls[0].message, /deactivate/);
  });

  it('never exposes password/hash in User.toJSON and rejects invalid reset ID', async () => {
    const doc = new User({
      name: 'Test User',
      email: 'test@example.com',
      password: 'SecretPassword123',
      role: 'EMT',
      refreshTokenHash: 'deadbeef',
    });
    const json = doc.toJSON();
    assert.equal('password' in json, false);
    assert.equal('refreshTokenHash' in json, false);

    let capturedErr = null;
    await resetUserPassword(
      { params: { id: 'bad-id' }, user: { _id: '507f1f77bcf86cd799439011' }, body: { newPassword: 'NewPassword123' } },
      {},
      (err) => { capturedErr = err; }
    );
    assert.equal(capturedErr?.statusCode, 400);
  });
});
