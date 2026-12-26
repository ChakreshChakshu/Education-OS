const crypto = require('node:crypto');

function delay(ms) {
  const safeMs = Math.max(0, Number(ms) || 0);
  return new Promise((resolve) => setTimeout(resolve, safeMs));
}

function generateId(prefix = '') {
  const id = crypto.randomUUID();
  return prefix ? `${String(prefix)}_${id}` : id;
}

function generateToken(byteLength = 32) {
  const size = Number.isInteger(byteLength) && byteLength > 0 ? byteLength : 32;
  return crypto.randomBytes(size).toString('hex');
}

function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

module.exports = {
  delay,
  generateId,
  generateToken,
  safeJsonParse
};
