const { BaseRepository } = require('./BaseRepository');
const { outboxEventsTable } = require('../schema/queue.schema');
const crypto = require('crypto');

class DrizzleOutboxRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = outboxEventsTable;
  }

  _resolveDb(client = null) {
    const target = client || this.db;
    if (!target) return null;
    if (typeof target.query === 'function') return target;
    if (target.pool && typeof target.pool.query === 'function') return target.pool;
    if (target.db && typeof target.db.query === 'function') return target.db;
    return target;
  }

  async create(eventData, client = null) {
    const db = this._resolveDb(client);
    const isUuid = typeof eventData.aggregateId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventData.aggregateId);
    const aggregateId = isUuid ? eventData.aggregateId : crypto.randomUUID();
    const record = {
      id: eventData.id || crypto.randomUUID(),
      eventName: eventData.eventName,
      aggregateType: eventData.aggregateType || 'General',
      aggregateId,
      payload: typeof eventData.payload === 'string' ? eventData.payload : JSON.stringify(eventData.payload || {}),
      status: eventData.status || 'PENDING',
      attempts: eventData.attempts || 0,
      lastError: eventData.lastError || null,
      processedAt: eventData.processedAt || null,
      createdAt: eventData.createdAt || new Date()
    };

    if (db && typeof db.query === 'function') {
      const sql = `
        INSERT INTO outbox_events (id, event_name, aggregate_type, aggregate_id, payload, status, attempts, last_error, processed_at, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *
      `;
      const res = await db.query(sql, [
        record.id,
        record.eventName,
        record.aggregateType,
        record.aggregateId,
        record.payload,
        record.status,
        record.attempts,
        record.lastError,
        record.processedAt,
        record.createdAt
      ]);
      return res.rows[0];
    }

    if (db && db.insert) {
      const rows = await db.insert(this.table).values(record).returning();
      return rows[0];
    }

    throw new Error('Database connection unavailable for OutboxRepository.create');
  }

  static getBackoffDelaySeconds(attempts) {
    const delays = [30, 120, 600, 1800, 3600];
    const idx = Math.min(Math.max(0, attempts - 1), delays.length - 1);
    return delays[idx];
  }

  async fetchPending(limit = 10, client = null) {
    const db = this._resolveDb(client);
    if (db && typeof db.query === 'function') {
      const sql = `
        SELECT id, event_name, aggregate_type, aggregate_id, payload, status, attempts, available_at, created_at
        FROM outbox_events
        WHERE status = 'PENDING'
          AND available_at <= NOW()
        ORDER BY available_at ASC, created_at ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      `;
      const res = await db.query(sql, [limit]);
      return res.rows.map(r => ({
        id: r.id,
        eventName: r.event_name,
        aggregateType: r.aggregate_type,
        aggregateId: r.aggregate_id,
        payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
        status: r.status,
        attempts: r.attempts,
        availableAt: r.available_at,
        createdAt: r.created_at
      }));
    }

    return [];
  }

  async dispatchIfPending(id, enqueue) {
    return this.db.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id FROM outbox_events
         WHERE id = $1 AND status = 'PENDING' AND available_at <= NOW()
         FOR UPDATE SKIP LOCKED`,
        [id]
      );
      if (!rows.length) return false;
      await enqueue(client);
      await this.markDispatched(id, client);
      return true;
    });
  }

  async markDispatched(id, client = null) {
    const db = this._resolveDb(client);
    const now = new Date();
    if (db && typeof db.query === 'function') {
      const sql = `
        UPDATE outbox_events
        SET status = 'DISPATCHED', processed_at = $1
        WHERE id = $2 AND status = 'PENDING'
        RETURNING id
      `;
      const res = await db.query(sql, [now, id]);
      return res.rows[0];
    }

    return null;
  }

  async markRetryOrFailed(id, error, { maxAttempts = 5, client = null } = {}) {
    const db = this._resolveDb(client);
    if (db && typeof db.query === 'function') {
      const { rows } = await db.query(
        `SELECT attempts FROM outbox_events WHERE id = $1 AND status = 'PENDING' LIMIT 1`,
        [id]
      );
      if (!rows.length) return null;
      const nextAttempts = (rows[0].attempts || 0) + 1;
      const exhausted = nextAttempts >= maxAttempts;
      const delaySeconds = DrizzleOutboxRepository.getBackoffDelaySeconds(nextAttempts);
      const sql = `
        UPDATE outbox_events
        SET status = $1::varchar,
            attempts = $2,
            last_error = $3,
            available_at = CASE WHEN $1::varchar = 'PENDING' THEN NOW() + ($4 * INTERVAL '1 second') ELSE available_at END
        WHERE id = $5 AND status = 'PENDING'
        RETURNING id, status, attempts, available_at
      `;
      const res = await db.query(sql, [
        exhausted ? 'FAILED' : 'PENDING',
        nextAttempts,
        String(error),
        delaySeconds,
        id
      ]);
      return res.rows[0] || null;
    }

    return null;
  }

  async markFailed(id, error, client = null) {
    const db = this._resolveDb(client);
    if (db && typeof db.query === 'function') {
      const sql = `
        UPDATE outbox_events
        SET status = 'FAILED', attempts = attempts + 1, last_error = $1
        WHERE id = $2 AND status = 'PENDING'
        RETURNING id
      `;
      const res = await db.query(sql, [String(error), id]);
      return res.rows[0];
    }

    return null;
  }
}

module.exports = { DrizzleOutboxRepository };
