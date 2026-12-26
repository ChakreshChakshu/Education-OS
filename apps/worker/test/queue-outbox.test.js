const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
let PGlite;
try {
  ({ PGlite } = require('@electric-sql/pglite'));
} catch {
  ({ PGlite } = require('../../api/node_modules/@electric-sql/pglite'));
}

const { WorkerPool } = require('../src/workers');
const { OutboxPublisher } = require('../src/outbox');
const { PROCESSORS } = require('../src/processors');
const { JOBS } = require('../src/jobs');
const {
  runMigrations,
  DrizzleOutboxRepository
} = require('../../../packages/infrastructure/database/src');
const { PostgresQueueProvider } = require('../../../packages/infrastructure/queue/src');

function createPGliteDb(pg) {
  return {
    query: async (sql, params) => {
      const res = await pg.query(sql, params);
      return { ...res, rowCount: res.affectedRows || res.rows.length };
    },
    transaction: (work) => pg.transaction((client) => work({
      query: async (s, p) => {
        const r = await client.query(s, p);
        return { ...r, rowCount: r.affectedRows || r.rows.length };
      }
    }))
  };
}

test('WorkerPool aborts timed-out jobs and schedules retry', async (t) => {
  let aborted = false;
  const retried = [];
  PROCESSORS['test.hang'] = (_payload, _job, { signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => {
      aborted = true;
      resolve();
    });
  });
  t.after(() => { delete PROCESSORS['test.hang']; });

  const mockQueue = {
    renewLease: async () => true,
    ack: async () => { throw new Error('Should not ack timed-out job'); },
    retry: async (id, err) => {
      retried.push({ id, error: err.message });
      return { id, status: 'PENDING' };
    }
  };

  const pool = new WorkerPool(mockQueue, { defaultTimeoutMs: 50 });
  await pool.executeJob({
    id: randomUUID(),
    jobName: 'test.hang',
    queueName: 'default',
    payload: {},
    attempts: 1,
    maxAttempts: 3
  });

  assert.equal(aborted, true);
  assert.equal(retried.length, 1);
  assert.match(retried[0].error, /timed out after 50ms/);
});

test('PostgresQueueProvider and WorkerPool enforce DB-backed idempotency across restarts and safe cancel', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = createPGliteDb(pg);
  await runMigrations(db);

  const queue = new PostgresQueueProvider(db);
  const key = `invite:${randomUUID()}`;
  const first = await queue.enqueue(JOBS.EMAIL_SEND, { idempotencyKey: key, to: 'a@b.test' }, { queueName: 'email' });
  const duplicate = await queue.enqueue(JOBS.EMAIL_SEND, { idempotencyKey: key, to: 'a@b.test' }, { queueName: 'email' });
  assert.equal(duplicate.id, first.id);

  // Mark first job COMPLETED
  const dequeued = await queue.dequeue('email', 1, 120);
  assert.equal(dequeued.length, 1);
  await queue.ack(first.id, dequeued[0].attempts);

  // Completed job cannot be cancelled
  assert.equal(await queue.cancel(first.id), null);

  // Fresh WorkerPool (empty in-memory Set) still skips duplicate via DB check
  const freshPool = new WorkerPool(queue);
  let ranCount = 0;
  PROCESSORS['test.idem'] = async () => { ranCount++; };
  t.after(() => { delete PROCESSORS['test.idem']; });

  let ackedId = null;
  const trackingQueue = {
    hasCompletedIdempotencyKey: (k) => queue.hasCompletedIdempotencyKey(k),
    ack: async (id) => { ackedId = id; return { id, status: 'COMPLETED' }; }
  };
  const restartedPool = new WorkerPool(trackingQueue);
  const dupJobId = randomUUID();
  await restartedPool.executeJob({
    id: dupJobId,
    jobName: 'test.idem',
    queueName: 'default',
    payload: { idempotencyKey: key },
    attempts: 1,
    maxAttempts: 3
  });
  assert.equal(ranCount, 0);
  assert.equal(ackedId, dupJobId);
  assert.ok(freshPool);
});

test('OutboxPublisher schedules retries with backoff and escalates to FAILED only after maxAttempts', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = createPGliteDb(pg);
  await runMigrations(db);

  const outboxRepo = new DrizzleOutboxRepository(db);
  const event = await outboxRepo.create({
    eventName: 'UserRegistered',
    aggregateType: 'User',
    aggregateId: randomUUID(),
    payload: { email: 'retry@example.test', name: 'Retry User' }
  });

  const failingQueue = {
    enqueue: async () => { throw new Error('Transient queue error'); }
  };
  const publisher = new OutboxPublisher(outboxRepo, failingQueue);

  // Attempt 1 fails -> stays PENDING with future available_at
  await publisher.poll();
  const { rows: [after1] } = await db.query(
    'SELECT status, attempts, available_at > NOW() AS backed_off FROM outbox_events WHERE id = $1',
    [event.id]
  );
  assert.equal(after1.status, 'PENDING');
  assert.equal(after1.attempts, 1);
  assert.equal(after1.backed_off, true);
  assert.equal((await outboxRepo.fetchPending(10)).length, 0);

  // Exhaust remaining attempts -> transitions to FAILED
  const r2 = await outboxRepo.markRetryOrFailed(event.id, 'err2', { maxAttempts: 2 });
  assert.equal(r2.status, 'FAILED');
  assert.equal(r2.attempts, 2);
});
