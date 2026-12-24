import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  getSafeReturnTo,
  isSafeAuditPath,
  getAuditPathFromScanned,
  canAccessReturnTo,
} from '../src/utils/qrPath.js';
import { extractErrorMessage } from '../src/utils/errorMessage.js';

describe('QR scanning & safe redirect helpers', () => {
  it('unwraps backend-generated /login?returnTo=%2Faudit%2F... QR URLs', () => {
    const qr =
      'https://ambulance.mapims.edu.in/login?returnTo=' +
      encodeURIComponent('/audit/TN-19-BZ-1980/fill?t=abc123');
    assert.equal(getAuditPathFromScanned(qr), '/audit/TN-19-BZ-1980/fill?t=abc123');
    assert.equal(isSafeAuditPath(getAuditPathFromScanned(qr)), true);
  });

  it('accepts direct /audit/ paths and plain plate strings', () => {
    assert.equal(getAuditPathFromScanned('/audit/TN-19-BZ-1980'), '/audit/TN-19-BZ-1980');
    assert.equal(getAuditPathFromScanned('tn-19-bz-1980'), '/audit/TN-19-BZ-1980');
  });

  it('blocks protocol-relative, backslash, control-char, and non-http schemes', () => {
    assert.equal(getAuditPathFromScanned('//evil.com/audit/x'), null);
    assert.equal(getAuditPathFromScanned('/audit/x\\evil'), null);
    assert.equal(getAuditPathFromScanned('/audit/x\tevil'), null);
    assert.equal(getAuditPathFromScanned('javascript:alert(1)'), null);
    assert.equal(getAuditPathFromScanned('https://evil.com/login?returnTo=https://evil.com'), null);
    assert.equal(getSafeReturnTo('//evil.com'), null);
    assert.equal(getSafeReturnTo('/\\evil.com'), null);
    assert.equal(getSafeReturnTo('/audit/x\nfoo'), null);
    assert.equal(getSafeReturnTo('/scan'), '/scan');
  });

  it('allows logged-in users to skip /login when authorized for returnTo', () => {
    const fill = '/audit/TN-19-BZ-1980/fill?t=abc123';
    assert.equal(canAccessReturnTo(fill, 'EMT'), true);
    assert.equal(canAccessReturnTo(fill, 'ADMIN'), false);
    assert.equal(canAccessReturnTo(fill, 'SUPERVISOR'), false);
    assert.equal(canAccessReturnTo(fill, 'ASSESSOR_VIEW'), false);
    assert.equal(canAccessReturnTo('/audit/TN-19-BZ-1980', 'ADMIN'), true);
    assert.equal(canAccessReturnTo('/scan', 'EMT'), true);
    assert.equal(canAccessReturnTo('/scan', 'ADMIN'), false);
    assert.equal(canAccessReturnTo('/admin/users', 'ADMIN'), true);
    assert.equal(canAccessReturnTo('/admin/users', 'EMT'), false);
    assert.equal(canAccessReturnTo('/supervisor/actions', 'SUPERVISOR'), true);
    assert.equal(canAccessReturnTo('/reports', 'ASSESSOR_VIEW'), true);
    assert.equal(canAccessReturnTo('/login?returnTo=%2Fscan', 'EMT'), false);
    assert.equal(canAccessReturnTo('//evil.com', 'EMT'), false);
  });
});

describe('extractErrorMessage', () => {
  it('prefers Zod field-level errors, then server message, then network hint', () => {
    assert.equal(
      extractErrorMessage({ response: { data: { errors: [{ message: 'A' }, { message: 'B' }] } } }),
      'A; B'
    );
    assert.equal(
      extractErrorMessage({ response: { data: { errors: [{ field: 'tripMeta.fromPlaceId', message: 'Too long' }] } } }),
      'tripMeta.fromPlaceId: Too long'
    );
    assert.equal(
      extractErrorMessage({ response: { data: { message: 'Conflict' } } }),
      'Conflict'
    );
    assert.ok(extractErrorMessage({ code: 'ERR_NETWORK' }).includes('Cannot reach the server'));
    assert.equal(extractErrorMessage({}, 'Fallback'), 'Fallback');
  });
});
