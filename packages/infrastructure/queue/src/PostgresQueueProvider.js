const { QueueProvider } = require('./QueueProvider');
const crypto = require('crypto');
const path = require('path');

let pg;
try {
  pg = require('pg');
} catch (e) {
  try {
    const apiPgPath = path.resolve(__dirname, '../../../../apps/api/node_modules/pg');
    pg = require(apiPgPath);
  } catch (err) { /* pg resolved from workspace */ }
}

class PostgresQueueProvider extends QueueProvider {
  constructor(databaseClient = null) {
    super();
    this.db = databaseClient;
    this._pool = null;
  }

  async _getQueryClient() {
    if (this.db) {
      if (typeof this.db.query === 'function') {
        return this.db;
      }
      if (this.db.pool && typeof this.db.pool.query === 'function') {
        return this.db.pool;
      }
      if (this.db.client && this.db.client.pool) {
        return this.db.client.pool;
      }
    }

    if (this._pool) {
      return this._pool;
    }

    const connStr = process.env.DATABASE_URL;
    if (!connStr) {
      throw new Error('[PostgresQueueProvider FATAL] DATABASE_URL missing for PostgreSQL queue connection.');
    }

    if (!pg) {
      throw new Error('[PostgresQueueProvider FATAL] pg driver not available.');
    }

    this._pool = new pg.Pool({
      connectionString: connStr,
      ssl: { rejectUnauthorized: true },
      max: 10,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
      statement_timeout: 30_000,
      query_timeout: 30_000
    });
    this._pool.on('error', () => {
      // Transient idle pool errors are handled on subsequent queries
    });

    return this._pool;
  }

  static getBackoffDelay(attempts) {
    const delays = [30, 120, 600, 1800, 3600]; // 30s, 2m, 10m, 30m, 1h
    const idx = Math.min(Math.max(0, attempts - 1), delays.length - 1);
    return delays[idx];
  }

  async enqueue(jobName, payload, options = {}) {
    const client = options.client || await this._getQueryClient();
    const id = options.id || crypto.randomUUID();
    const queueName = options.queueName || 'default';
    const priority = Number.isInteger(options.priority) ? options.priority : 0;
    const maxAttempts = options.maxAttempts || 5;
    const delaySeconds = options.delaySeconds || 0;
    const idempotencyKey = options.idempotencyKey || payload?.idempotencyKey || payload?._idempotencyKey || null;
    const serializedPayload = typeof payload === 'string' ? payload : JSON.stringify(payload || {});

    const sql = `
      INSERT INTO jobs (
        id, job_name, queue_name, idempotency_key, payload, status, priority,
        attempts, max_attempts, available_at, created_at
      ) VALUES (
        $1, $2, $3, $4, $5, 'PENDING', $6,
        0, $7, NOW() + ($8 * INTERVAL '1 second'), NOW()
      )
      ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL AND status IN ('PENDING', 'RUNNING', 'COMPLETED')
      DO NOTHING
      RETURNING *
    `;

    const res = await client.query(sql, [
      id,
      jobName,
      queueName,
      idempotencyKey,
      serializedPayload,
      priority,
      maxAttempts,
      delaySeconds
    ]);

    let row = res.rows[0];
    if (!row && idempotencyKey) {
      const existing = await client.query(
        `SELECT * FROM jobs
         WHERE idempotency_key = $1 AND status IN ('PENDING', 'RUNNING', 'COMPLETED')
         ORDER BY created_at DESC LIMIT 1`,
        [idempotencyKey]
      );
      row = existing.rows[0];
    }

    return {
      id: row.id,
      jobName: row.job_name,
      queueName: row.queue_name,
      idempotencyKey: row.idempotency_key || null,
      payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
      status: row.status,
      priority: row.priority,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      availableAt: row.available_at,
      createdAt: row.created_at
    };
  }

  async hasCompletedIdempotencyKey(idempotencyKey) {
    if (!idempotencyKey) return false;
    const client = await this._getQueryClient();
    const { rows } = await client.query(
      `SELECT 1 FROM jobs WHERE idempotency_key = $1 AND status = 'COMPLETED' LIMIT 1`,
      [idempotencyKey]
    );
    return rows.length > 0;
  }

  async dequeue(queueName = 'default', limit = 1, leaseSeconds = 120) {
    const client = await this._getQueryClient();

    // Atomic claim with SKIP LOCKED: prevents lock contention between parallel workers
    const sql = `
      WITH next_jobs AS (
        SELECT id
        FROM jobs
        WHERE status = 'PENDING'
          AND queue_name = $1
          AND available_at <= NOW()
        ORDER BY priority DESC, available_at ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      UPDATE jobs j
      SET status = 'RUNNING',
          started_at = NOW(),
          lease_until = NOW() + ($3 * INTERVAL '1 second'),
          attempts = j.attempts + 1
      FROM next_jobs
      WHERE j.id = next_jobs.id
      RETURNING j.id, j.job_name, j.queue_name, j.payload, j.status, j.priority,
                j.attempts, j.max_attempts, j.available_at, j.started_at, j.created_at
    `;

    const res = await client.query(sql, [queueName, limit, leaseSeconds]);
    return res.rows.map(r => ({
      id: r.id,
      jobName: r.job_name,
      queueName: r.queue_name,
      payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
      status: r.status,
      priority: r.priority,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
      availableAt: r.available_at,
      startedAt: r.started_at,
      createdAt: r.created_at
    }));
  }

  async renewLease(jobId, attempt, leaseSeconds = 120) {
    const client = await this._getQueryClient();
    const { rows } = await client.query(
      `UPDATE jobs SET lease_until = NOW() + ($3 * INTERVAL '1 second')
       WHERE id = $1 AND attempts = $2 AND status = 'RUNNING' AND lease_until > NOW()
       RETURNING id`, [jobId, attempt, leaseSeconds]
    );
    return rows.length > 0;
  }

  async reapStalled(leaseSeconds = 120) {
    const client = await this._getQueryClient();
    const { rows } = await client.query(
      `WITH stalled AS (
         SELECT id FROM jobs
         WHERE status = 'RUNNING' AND COALESCE(lease_until, started_at + ($1 * INTERVAL '1 second'), created_at) <= NOW()
         ORDER BY lease_until LIMIT 100 FOR UPDATE SKIP LOCKED
       )
       UPDATE jobs j
       SET status = CASE WHEN attempts >= max_attempts THEN 'DEAD_LETTER' ELSE 'PENDING' END,
           available_at = NOW(),
           failed_at = CASE WHEN attempts >= max_attempts THEN NOW() ELSE NULL END,
           lease_until = NULL,
           last_error = 'Worker lease expired'
       FROM stalled WHERE stalled.id = j.id
       RETURNING j.id`, [leaseSeconds]
    );
    return rows.length;
  }

  async ack(jobId, attempt = null) {
    const client = await this._getQueryClient();
    const sql = `
      UPDATE jobs
      SET status = 'COMPLETED', completed_at = NOW(), lease_until = NULL
      WHERE id = $1 AND status = 'RUNNING' AND ($2::integer IS NULL OR (attempts = $2 AND lease_until > NOW()))
      RETURNING id, status, completed_at
    `;
    const res = await client.query(sql, [jobId, attempt]);
    return res.rows[0] || null;
  }

  async retry(jobId, error, customDelaySeconds = null, attempt = null) {
    const client = await this._getQueryClient();
    const checkRes = await client.query(
      `SELECT attempts, max_attempts FROM jobs WHERE id = $1`,
      [jobId]
    );

    if (!checkRes.rows.length) return null;
    const { attempts, max_attempts } = checkRes.rows[0];

    const errStr = error ? (error.message || String(error)) : 'Unknown error';

    // If max attempts exhausted, move directly to DLQ
    if (attempts >= max_attempts) {
      return this.moveToDeadLetter(jobId, errStr, attempt);
    }

    const delay = customDelaySeconds !== null
      ? customDelaySeconds
      : PostgresQueueProvider.getBackoffDelay(attempts);

    const sql = `
      UPDATE jobs
      SET status = 'PENDING',
          available_at = NOW() + ($1 * INTERVAL '1 second'),
          last_error = $2, lease_until = NULL
      WHERE id = $3 AND status = 'RUNNING' AND ($4::integer IS NULL OR (attempts = $4 AND lease_until > NOW()))
      RETURNING id, status, attempts, available_at, last_error
    `;

    const res = await client.query(sql, [delay, errStr, jobId, attempt]);
    return res.rows[0] || null;
  }

  async moveToDeadLetter(jobId, error, attempt = null) {
    const client = await this._getQueryClient();
    const errStr = error ? (error.message || String(error)) : 'Exhausted retry attempts';
    const sql = `
      UPDATE jobs
      SET status = 'DEAD_LETTER',
          failed_at = NOW(),
          last_error = $1, lease_until = NULL
      WHERE id = $2 AND status = 'RUNNING' AND ($3::integer IS NULL OR (attempts = $3 AND lease_until > NOW()))
      RETURNING id, status, failed_at, last_error
    `;
    const res = await client.query(sql, [errStr, jobId, attempt]);
    return res.rows[0] || null;
  }

  async cancel(jobId) {
    const client = await this._getQueryClient();
    const sql = `
      UPDATE jobs
      SET status = 'CANCELLED', failed_at = NOW()
      WHERE id = $1 AND status = 'PENDING'
      RETURNING id, status
    `;
    const res = await client.query(sql, [jobId]);
    return res.rows[0] || null;
  }

  async process(queueName, processorCallback) {
    const jobs = await this.dequeue(queueName, 1);
    if (!jobs.length) return null;

    const job = jobs[0];
    try {
      await processorCallback(job.payload, job);
      await this.ack(job.id, job.attempts);
      return { success: true, jobId: job.id };
    } catch (err) {
      await this.retry(job.id, err, null, job.attempts);
      return { success: false, jobId: job.id, error: err.message };
    }
  }

  async close() {
    if (this._pool) {
      await this._pool.end();
      this._pool = null;
    }
  }
}

module.exports = { PostgresQueueProvider };
