const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { randomUUID } = require('node:crypto');

let PGlite;
try {
  ({ PGlite } = require('@electric-sql/pglite'));
} catch {
  ({ PGlite } = require('../../api/node_modules/@electric-sql/pglite'));
}

const { createLogger } = require('../../../packages/infrastructure/logger/src');
const {
  incrementCounter,
  setGauge,
  observeHistogram,
  trackException,
  registerExceptionHook,
  renderPrometheusMetrics,
  resetMetrics
} = require('../../../packages/infrastructure/monitoring/src');
const { runMigrations } = require('../../../packages/infrastructure/database/src');
const { RazorpayClient } = require('../src/services/razorpay');
const { BillingService } = require('../src/services/billing');
const { startScheduler, getUtcDateKey } = require('../src/scheduler');
const { startHealthServer } = require('../src/health');
const { JOBS } = require('../src/jobs');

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

test('Logger emits structured JSON and redacts sensitive fields', () => {
  const outLines = [];
  const errLines = [];
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  stdout.on('data', (chunk) => outLines.push(chunk.toString('utf8')));
  stderr.on('data', (chunk) => errLines.push(chunk.toString('utf8')));

  const logger = createLogger({ service: 'eos-worker', stdout, stderr }).child({ component: 'billing' });
  logger.info({ tenantId: 't-1', apiKey: 'rzp_secret_123', password: 'pw', nested: { token: 'jwt' } }, 'Sync started');
  logger.error('Sync failed', new Error('Razorpay timeout'), { authorization: 'Basic abc' });

  const infoRecord = JSON.parse(outLines.join('').trim());
  assert.equal(infoRecord.level, 'INFO');
  assert.equal(infoRecord.service, 'eos-worker');
  assert.equal(infoRecord.component, 'billing');
  assert.equal(infoRecord.tenantId, 't-1');
  assert.equal(infoRecord.apiKey, '[REDACTED]');
  assert.equal(infoRecord.password, '[REDACTED]');
  assert.equal(infoRecord.nested.token, '[REDACTED]');
  assert.equal(infoRecord.message, 'Sync started');
  assert.ok(infoRecord.timestamp);

  const errRecord = JSON.parse(errLines.join('').trim());
  assert.equal(errRecord.level, 'ERROR');
  assert.equal(errRecord.authorization, '[REDACTED]');
  assert.equal(errRecord.err.message, 'Razorpay timeout');
});

test('Monitoring renders Prometheus metrics and invokes exception hooks', async () => {
  resetMetrics();
  incrementCounter('eos_test_jobs_total', { status: 'completed' }, 2);
  setGauge('eos_test_inflight', {}, 1);
  observeHistogram('eos_test_duration_seconds', { queue: 'billing' }, 0.42);

  const hookCalls = [];
  const unsubscribe = registerExceptionHook((err, ctx) => {
    hookCalls.push({ message: err.message, component: ctx.component });
  });

  try {
    trackException(new Error('Boom'), { component: 'scheduler' });
    const prom = renderPrometheusMetrics();
    assert.match(prom, /# TYPE eos_test_jobs_total counter/);
    assert.match(prom, /eos_test_jobs_total\{status="completed"\} 2/);
    assert.match(prom, /eos_test_inflight 1/);
    assert.match(prom, /eos_test_duration_seconds_sum\{queue="billing"\} 0\.42/);
    assert.match(prom, /eos_exceptions_total\{component="scheduler",name="Error"\} 1/);
    assert.equal(hookCalls.length, 1);
    assert.equal(hookCalls[0].message, 'Boom');
  } finally {
    unsubscribe();
  }
});

test('RazorpayClient authenticates with Basic Auth and enforces timeout', async () => {
  const calls = [];
  const client = new RazorpayClient({
    keyId: 'rzp_test_key',
    keySecret: 'rzp_test_secret',
    timeoutMs: 30,
    fetchFn: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/customers')) {
        return new Response(JSON.stringify({ id: 'cust_123', email: 'owner@school.edu' }), { status: 200 });
      }
      return new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
      });
    }
  });

  const customer = await client.createCustomer({
    name: 'Acme School',
    email: 'owner@school.edu',
    notes: { tenantId: 't-1' }
  });
  assert.equal(customer.id, 'cust_123');
  const expectedAuth = `Basic ${Buffer.from('rzp_test_key:rzp_test_secret').toString('base64')}`;
  assert.equal(calls[0].init.headers.Authorization, expectedAuth);

  await assert.rejects(
    () => client.fetchSubscription('sub_slow'),
    /timed out after 30ms/
  );
});

test('BillingService initializes Razorpay tenant billing, runs recurring sync, and fails fast in production without keys', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = createPGliteDb(pg);
  await runMigrations(db);

  const tenantId = randomUUID();
  const userId = randomUUID();
  await db.query(
    `INSERT INTO tenants (id, name, slug, status, settings_json) VALUES ($1, $2, $3, 'ACTIVE', '{}'::jsonb)`,
    [tenantId, 'Apex Academy', `apex-${Date.now()}`]
  );
  await db.query(
    `INSERT INTO users (id, email, password_hash, name, status) VALUES ($1, $2, 'hash', 'Owner', 'ACTIVE')`,
    [userId, 'founder@apex.edu']
  );
  await db.query(
    `INSERT INTO user_tenant_memberships (id, user_id, tenant_id, status) VALUES ($1, $2, $3, 'ACTIVE')`,
    [randomUUID(), userId, tenantId]
  );

  // Fail-fast in production when Razorpay credentials are absent
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => { process.env.NODE_ENV = prevNodeEnv; });

  const unconfiguredService = new BillingService({
    dbClient: db,
    razorpayClient: new RazorpayClient({ keyId: '', keySecret: '' })
  });
  await assert.rejects(
    () => unconfiguredService.handleJob({ tenantId, action: 'INITIALIZE_TENANT_BILLING' }),
    /RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required/
  );

  // Configured Razorpay mock API
  let customerCalls = 0;
  let subCalls = 0;
  const mockRazorpay = new RazorpayClient({
    keyId: 'rzp_live_id',
    keySecret: 'rzp_live_secret',
    defaultPlanId: 'plan_eos_pro',
    fetchFn: async (url) => {
      if (url.endsWith('/customers')) {
        customerCalls++;
        return new Response(JSON.stringify({ id: 'cust_apex_1' }), { status: 200 });
      }
      if (url.endsWith('/subscriptions')) {
        subCalls++;
        return new Response(JSON.stringify({
          id: 'sub_apex_1',
          plan_id: 'plan_eos_pro',
          status: 'created',
          short_url: 'https://rzp.io/i/sub_apex_1',
          paid_count: 0,
          remaining_count: 12
        }), { status: 200 });
      }
      if (url.includes('/subscriptions/sub_apex_1')) {
        return new Response(JSON.stringify({
          id: 'sub_apex_1',
          plan_id: 'plan_eos_pro',
          status: 'halted',
          paid_count: 1,
          remaining_count: 11,
          charge_at: 1800000000
        }), { status: 200 });
      }
      if (url.includes('/invoices?subscription_id=sub_apex_1')) {
        return new Response(JSON.stringify({
          items: [{ id: 'inv_1', status: 'issued', amount_due: 490000 }]
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { description: 'Unexpected endpoint' } }), { status: 404 });
    }
  });

  const service = new BillingService({ dbClient: db, razorpayClient: mockRazorpay });
  const initRes = await service.handleJob({ tenantId, action: 'INITIALIZE_TENANT_BILLING' });
  assert.equal(initRes.success, true);
  assert.equal(initRes.billing.customerId, 'cust_apex_1');
  assert.equal(initRes.billing.subscriptionId, 'sub_apex_1');

  // Idempotent repeat does not re-create Razorpay customer/subscription
  const repeatRes = await service.handleJob({ tenantId, action: 'INITIALIZE_TENANT_BILLING' });
  assert.equal(repeatRes.skipped, true);
  assert.equal(customerCalls, 1);
  assert.equal(subCalls, 1);

  // Scheduled sweep updates status to halted + delinquentAt + latest invoice
  const sweepRes = await service.handleJob({ action: 'RUN_DUE_BILLING', scheduledDate: '2026-12-25' });
  assert.equal(sweepRes.success, true);
  assert.equal(sweepRes.synced, 1);

  const checkRow = await db.query('SELECT settings_json FROM tenants WHERE id = $1', [tenantId]);
  const billingState = checkRow.rows[0].settings_json.billing;
  assert.equal(billingState.status, 'halted');
  assert.equal(billingState.latestInvoiceId, 'inv_1');
  assert.ok(billingState.delinquentAt);

  // Reject unknown action instead of faking success
  await assert.rejects(
    () => service.handleJob({ tenantId, action: 'BOGUS_ACTION' }),
    /Unsupported billing\.recurring action/
  );
});

test('Scheduler enqueues idempotent daily billing job and stops cleanly', async (t) => {
  const enqueued = [];
  const queueProvider = {
    enqueue: async (jobName, payload, options) => {
      enqueued.push({ jobName, payload, options });
      return { id: 'job-sched-1', jobName };
    }
  };

  const scheduler = startScheduler(queueProvider, {
    intervalMs: 60_000,
    now: () => new Date('2026-12-25T05:00:00.000Z')
  });
  t.after(() => scheduler.stop());

  assert.equal(scheduler.isActive(), true);
  assert.equal(getUtcDateKey(new Date('2026-12-25T05:00:00.000Z')), '2026-12-25');

  const job = await scheduler.runNow();
  assert.equal(job.id, 'job-sched-1');
  assert.equal(enqueued.length, 1);
  assert.equal(enqueued[0].jobName, JOBS.BILLING_RECURRING);
  assert.equal(enqueued[0].options.queueName, 'billing');
  assert.equal(enqueued[0].options.idempotencyKey, 'scheduler:billing.recurring:2026-12-25');

  scheduler.stop();
  assert.equal(scheduler.isActive(), false);
});

test('Worker health server serves /health, /ready (503 on drain/failure), and /metrics', async (t) => {
  let shuttingDown = false;
  let dbHealthy = true;
  const workerPool = { active: true, inFlightJobs: new Set(['job-1:1']) };
  const outboxPublisher = { timer: {} };
  const dbClient = {
    query: async () => {
      if (!dbHealthy) throw new Error('DB offline');
      return { rows: [{ '?column?': 1 }] };
    }
  };

  const healthServer = await startHealthServer({
    port: 0,
    host: '127.0.0.1',
    dbClient,
    workerPool,
    outboxPublisher,
    isShuttingDown: () => shuttingDown
  });
  t.after(() => healthServer.close());

  const baseUrl = `http://127.0.0.1:${healthServer.port}`;

  const liveRes = await fetch(`${baseUrl}/health/live`);
  assert.equal(liveRes.status, 200);
  const liveBody = await liveRes.json();
  assert.equal(liveBody.status, 'ok');

  const readyRes = await fetch(`${baseUrl}/ready`);
  assert.equal(readyRes.status, 200);
  const readyBody = await readyRes.json();
  assert.equal(readyBody.status, 'ready');
  assert.equal(readyBody.inFlightJobs, 1);

  dbHealthy = false;
  const dbDownRes = await fetch(`${baseUrl}/ready`);
  assert.equal(dbDownRes.status, 503);

  dbHealthy = true;
  shuttingDown = true;
  const drainingRes = await fetch(`${baseUrl}/ready`);
  assert.equal(drainingRes.status, 503);

  const metricsRes = await fetch(`${baseUrl}/metrics`);
  assert.equal(metricsRes.status, 200);
  const metricsText = await metricsRes.text();
  assert.match(metricsText, /eos_worker_in_flight_jobs 1/);
});
