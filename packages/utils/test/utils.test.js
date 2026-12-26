const test = require('node:test');
const assert = require('node:assert/strict');
const { delay, generateId, generateToken, safeJsonParse } = require('../src');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test('generateId uses crypto.randomUUID and generateToken produces hex tokens', () => {
  const raw = generateId();
  const prefixed = generateId('usr');
  assert.match(raw, UUID_RE);
  assert.ok(prefixed.startsWith('usr_'));
  assert.match(prefixed.slice(4), UUID_RE);
  assert.notEqual(generateId(), generateId());

  const token = generateToken(16);
  assert.equal(token.length, 32);
  assert.match(token, /^[0-9a-f]+$/);
});

test('safeJsonParse and delay handle invalid inputs safely', async () => {
  assert.deepEqual(safeJsonParse('{"ok":true}'), { ok: true });
  assert.deepEqual(safeJsonParse('{bad-json', { fallback: true }), { fallback: true });
  await delay(1);
});
