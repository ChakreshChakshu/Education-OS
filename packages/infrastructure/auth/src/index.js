const crypto = require('node:crypto');

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Burn constant-time work against bufA so length mismatch does not short-circuit timing
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function sha256Hex(value) {
  if (typeof value !== 'string' && !Buffer.isBuffer(value)) {
    throw new TypeError('sha256Hex expects a string or Buffer');
  }
  return crypto.createHash('sha256').update(value).digest('hex');
}

function createHmacSignature(payload, secret) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('HMAC secret must be a non-empty string');
  }
  const normalized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return crypto.createHmac('sha256', secret).update(normalized).digest('hex');
}

function verifyHmacSignature(payload, signature, secret) {
  if (typeof signature !== 'string' || !signature) return false;
  const expected = createHmacSignature(payload, secret);
  return constantTimeEqual(expected, signature);
}

function extractBearerToken(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match ? match[1].trim() : null;
}

module.exports = {
  constantTimeEqual,
  sha256Hex,
  createHmacSignature,
  verifyHmacSignature,
  extractBearerToken
};
