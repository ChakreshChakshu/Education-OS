let drizzleNodePg, drizzleNeon, pg, neonPool, createLogger;

const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

try {
  drizzleNodePg = require('drizzle-orm/node-postgres').drizzle;
} catch (e) {
  try {
    const apiDrizzlePath = path.resolve(__dirname, '../../../../../apps/api/node_modules/drizzle-orm/node-postgres');
    drizzleNodePg = require(apiDrizzlePath).drizzle;
  } catch (err) { /* drizzle-orm optional */ }
}

try {
  pg = require('pg');
} catch (e) {
  try {
    const apiPgPath = path.resolve(__dirname, '../../../../../apps/api/node_modules/pg');
    pg = require(apiPgPath);
  } catch (err) { /* pg resolved from workspace */ }
}

try {
  drizzleNeon = require('drizzle-orm/neon-serverless').drizzle;
  neonPool = require('@neondatabase/serverless').Pool;
} catch (e) { /* neon optional */ }

try {
  ({ createLogger } = require('../../../../logger/src'));
} catch (e) { /* @eos/infra-logger optional */
  createLogger = null;
}

const TRANSIENT_ERROR_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNREFUSED', '57P01', '57P03', '08001', '08006']);

function isTransientDbError(err) {
  if (!err) return false;
  if (TRANSIENT_ERROR_CODES.has(err.code)) return true;
  const msg = String(err.message || '');
  return /ECONNRESET|ETIMEDOUT|Connection terminated unexpectedly/i.test(msg);
}

class DatabaseClient {
  constructor(config = {}) {
    this.config = config;
    this.connected = false;
    this.db = null;
    this.pool = null;
    this._connectPromise = null;
    this.transactions = new AsyncLocalStorage();
    this.logger = config.logger || (createLogger ? createLogger({ service: 'eos-database', component: 'db-client' }) : null);
  }

  _log(level, msg, meta = {}) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level](meta, msg);
    }
  }

  async connect() {
    const client = this.transactions.getStore();
    if (client) return client;
    if (this.connected && this.db) return this.db;
    if (this._connectPromise) return this._connectPromise;

    this._connectPromise = this._connectInternal().finally(() => {
      this._connectPromise = null;
    });
    return this._connectPromise;
  }

  async _connectInternal() {
    if (this.connected && this.db) return this.db;

    const connStr = (this.config && this.config.connectionString) || process.env.DATABASE_URL;
    if (!connStr) {
      throw new Error('[DatabaseClient FATAL] DATABASE_URL environment variable is missing! Direct Neon PostgreSQL connection is strictly required. Local memory fallback is disabled.');
    }

    const connectionTimeoutMillis = this.config.connectionTimeoutMillis || 10_000;
    const idleTimeoutMillis = this.config.idleTimeoutMillis || 30_000;
    const statementTimeoutMs = this.config.statementTimeoutMs || 30_000;
    const queryTimeoutMs = this.config.queryTimeoutMs || 30_000;

    // 1. Try Neon Serverless Pool if available & target URL is Neon DB
    if (drizzleNeon && neonPool && connStr.includes('neon.tech')) {
      try {
        this.pool = new neonPool({
          connectionString: connStr,
          connectionTimeoutMillis,
          idleTimeoutMillis
        });
        this.pool.on?.('error', (err) => {
          this._log('error', 'Idle Neon pool client error', { err: err.message });
        });
        this.db = drizzleNeon(this.pool);
        this.connected = true;
        this._log('info', 'Connected to Neon PostgreSQL Cloud (Serverless Driver)');
        return this.db;
      } catch (err) {
        this._log('warn', 'Neon Serverless pool connection warning; falling back to pg', { err: err.message });
      }
    }

    // 2. Standard pg driver with explicit pool timeouts
    if (pg) {
      const pool = new pg.Pool({
        connectionString: connStr,
        ssl: this.config.ssl !== undefined ? this.config.ssl : { rejectUnauthorized: true },
        max: (this.config && this.config.maxConnections) || 10,
        connectionTimeoutMillis,
        idleTimeoutMillis,
        statement_timeout: statementTimeoutMs,
        query_timeout: queryTimeoutMs
      });
      pool.on('error', (err) => {
        this._log('error', 'Idle pool client error', { err: err.message });
      });

      this.pool = pool;
      this.db = drizzleNodePg ? drizzleNodePg(this.pool) : this.pool;
      this.connected = true;
      this._log('info', 'Connected to PostgreSQL pool (pg driver)', {
        maxConnections: (this.config && this.config.maxConnections) || 10,
        connectionTimeoutMillis,
        idleTimeoutMillis
      });
      return this.db;
    }

    throw new Error('[DatabaseClient FATAL] Could not initialize PostgreSQL driver (pg). Direct Neon Cloud connection failed.');
  }

  async query(...args) {
    const client = this.transactions.getStore();
    if (client) return client.query(...args);
    if (!this.connected) {
      await this.connect();
    }

    const executor = this.pool && typeof this.pool.query === 'function'
      ? this.pool
      : (this.db && typeof this.db.query === 'function' ? this.db : null);

    if (!executor) {
      throw new Error('[DatabaseClient] Query failed: client not connected');
    }

    const maxRetries = Number.isInteger(this.config.queryRetries) ? this.config.queryRetries : 1;
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await executor.query(...args);
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && isTransientDbError(err)) {
          await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  async transaction(work) {
    const current = this.transactions.getStore();
    if (current) return work(current);
    if (!this.connected) await this.connect();
    const client = await this.pool.connect();
    const onClientError = (err) => {
      this._log('error', 'Transaction client error', { err: err.message });
    };
    client.on?.('error', onClientError);
    let rollbackError;
    try {
      await client.query('BEGIN');
      const result = await this.transactions.run(client, () => work(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (failure) {
        rollbackError = failure;
      }
      throw error;
    } finally {
      client.off?.('error', onClientError);
      client.release(rollbackError);
    }
  }

  async disconnect() {
    this._connectPromise = null;
    if (this.pool && typeof this.pool.end === 'function') {
      await this.pool.end();
    }
    this.connected = false;
    this.db = null;
    this.pool = null;
    this._log('info', 'Disconnected from PostgreSQL instance');
  }
}

module.exports = { DatabaseClient, isTransientDbError };
