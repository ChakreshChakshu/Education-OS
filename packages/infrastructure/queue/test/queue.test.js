const test = require('node:test');
const assert = require('node:assert/strict');
const { PostgresQueueProvider } = require('../src');

test('PostgresQueueProvider validates DATABASE_URL, computes escalating backoff, and handles cancel', async (t) => {
  const prevUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  t.after(() => {
    if (prevUrl !== undefined) process.env.DATABASE_URL = prevUrl;
  });

  const noDbQueue = new PostgresQueueProvider();
  await assert.rejects(() => noDbQueue.enqueue('email.send', {}), /DATABASE_URL missing/);

  assert.equal(PostgresQueueProvider.getBackoffDelay(1), 30);
  assert.equal(PostgresQueueProvider.getBackoffDelay(3), 600);
  assert.equal(PostgresQueueProvider.getBackoffDelay(10), 3600);

  const mockQueue = new PostgresQueueProvider({
    query: async () => ({ rows: [{ id: 'j-1', status: 'CANCELLED' }] })
  });
  const cancelled = await mockQueue.cancel('j-1');
  assert.equal(cancelled.status, 'CANCELLED');
});
