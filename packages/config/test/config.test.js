const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig, validateConfig, parsePort } = require('../src');

test('loadConfig uses API port 3001 default and omits hardcoded DB password', () => {
  const cfg = loadConfig({});
  assert.equal(cfg.port, 3001);
  assert.equal(cfg.database.url, '');
  assert.throws(() => parsePort('abc'), /Invalid PORT/);
});

test('validateConfig fails fast in production when required secrets are missing or weak', () => {
  assert.throws(
    () => validateConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:password@localhost:5432/education_os',
      JWT_SECRET: 'short',
      APP_URL: 'http://localhost:3000'
    }),
    /DATABASE_URL cannot use an insecure default password[\s\S]*JWT_SECRET must be at least 32 characters[\s\S]*APP_URL must use https:\/\//
  );

  const valid = validateConfig({
    NODE_ENV: 'production',
    PORT: '3001',
    DATABASE_URL: 'postgresql://app:strongpass@db.example.com:5432/eos',
    JWT_SECRET: 'a_very_strong_random_jwt_secret_key_over_32_chars',
    APP_URL: 'https://app.educationos.example'
  });
  assert.equal(valid.port, 3001);
  assert.equal(valid.env, 'production');
});
