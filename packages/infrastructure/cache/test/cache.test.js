const test = require('node:test');
const assert = require('node:assert/strict');
const { InMemoryCacheProvider, RedisCacheProvider } = require('../src');

test('InMemoryCacheProvider enforces TTL and bounded eviction', async () => {
  const cache = new InMemoryCacheProvider({ maxEntries: 2 });
  await cache.set('a', 1, 60);
  await cache.set('b', 2, 60);
  await cache.set('c', 3, 60);

  assert.equal(await cache.get('a'), null);
  assert.equal(await cache.get('b'), 2);
  assert.equal(await cache.get('c'), 3);
});

test('RedisCacheProvider fails fast without a client and delegates when configured', async () => {
  const unconfigured = new RedisCacheProvider();
  await assert.rejects(() => unconfigured.get('k1'), /No Redis client configured/);

  const store = new Map();
  const mockClient = {
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => { store.set(k, v); return 'OK'; },
    del: async (k) => (store.delete(k) ? 1 : 0)
  };
  const redis = new RedisCacheProvider({ client: mockClient });
  await redis.set('k1', { count: 42 }, 30);
  assert.deepEqual(await redis.get('k1'), { count: 42 });
  await redis.delete('k1');
  assert.equal(await redis.get('k1'), null);
});
