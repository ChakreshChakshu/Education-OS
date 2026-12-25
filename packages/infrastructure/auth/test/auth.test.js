const test = require('node:test');
const assert = require('node:assert/strict');
const {
  constantTimeEqual,
  sha256Hex,
  createHmacSignature,
  verifyHmacSignature,
  extractBearerToken
} = require('../src');

test('Auth helpers provide constant-time comparisons, HMAC signing, and Bearer parsing', () => {
  assert.equal(constantTimeEqual('secret-value', 'secret-value'), true);
  assert.equal(constantTimeEqual('secret-value', 'secret-val'), false);
  assert.equal(constantTimeEqual(null, 'abc'), false);

  const hash = sha256Hex('education-os');
  assert.equal(hash.length, 64);

  const sig = createHmacSignature({ event: 'test' }, 'hmac-secret');
  assert.equal(verifyHmacSignature({ event: 'test' }, sig, 'hmac-secret'), true);
  assert.equal(verifyHmacSignature({ event: 'tampered' }, sig, 'hmac-secret'), false);

  assert.equal(extractBearerToken('Bearer tok_123'), 'tok_123');
  assert.equal(extractBearerToken('Basic abc'), null);
});
