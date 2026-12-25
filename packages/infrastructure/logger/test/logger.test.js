const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { createLogger } = require('../src');

test('Logger respects LOG_LEVEL thresholds, writes JSON lines, and redacts secrets recursively', () => {
  const out = [];
  const err = [];
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  stdout.on('data', (chunk) => out.push(chunk.toString('utf8')));
  stderr.on('data', (chunk) => err.push(chunk.toString('utf8')));

  const logger = createLogger({ service: 'test-service', level: 'warn', stdout, stderr }).child({ requestId: 'req-1' });
  logger.info('ignored info');
  logger.warn({ token: 'secret-token', safe: 'ok' }, 'warning triggered');
  logger.error('boom', new Error('DB down'), { nested: { apiKey: 'key-123' } });

  assert.equal(out.length, 1);
  const warnObj = JSON.parse(out[0].trim());
  assert.equal(warnObj.level, 'WARN');
  assert.equal(warnObj.requestId, 'req-1');
  assert.equal(warnObj.token, '[REDACTED]');
  assert.equal(warnObj.safe, 'ok');

  assert.equal(err.length, 1);
  const errObj = JSON.parse(err[0].trim());
  assert.equal(errObj.level, 'ERROR');
  assert.equal(errObj.err.message, 'DB down');
  assert.equal(errObj.nested.apiKey, '[REDACTED]');
});
