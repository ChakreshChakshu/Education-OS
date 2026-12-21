let drizzleNodePg, drizzleNeon, pg, neonPool;

const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

try {
  drizzleNodePg = require('drizzle-orm/node-postgres').drizzle;
} catch (e) {
  try {
    const apiDrizzlePath = path.resolve(__dirname, '../../../../../apps/api/node_modules/drizzle-orm/node-postgres');
    drizzleNodePg = require(apiDrizzlePath).drizzle;
  } catch (err) {}
}

try {
  pg = require('pg');
} catch (e) {
  try {
    const apiPgPath = path.resolve(__dirname, '../../../../../apps/api/node_modules/pg');
    pg = require(apiPgPath);
  } catch (err) {}
}

try {
  drizzleNeon = require('drizzle-orm/neon-serverless').drizzle;
  neonPool = require('@neondatabase/serverless').Pool;
} catch (e) {}

class DatabaseClient {
  constructor(config = {}) {
    this.config = config;
    this.connected = false;
    this.db = null;
    this.pool = null;
    this.transactions = new AsyncLocalStorage();
  }

  async connect() {
    const client = this.transactions.getStore();
    if (client) return client;
    if (this.connected) return this.db;

    const connStr = (this.config && this.config.connectionString) || process.env.DATABASE_URL;

    if (!connStr) {
      throw new Error('[DatabaseClient FATAL] DATABASE_URL environment variable is missing! Direct Neon PostgreSQL connection is strictly required. Local memory fallback is disabled.');
    }

    // 1. Try Neon Serverless Pool if available & target URL is Neon DB
    if (drizzleNeon && neonPool && connStr.includes('neon.tech')) {
      try {
        this.pool = new neonPool({ connectionString: connStr });
        this.pool.on?.('error', (err) => {
          console.error('[DatabaseClient] Idle pool client error:', err.message);
        });
        this.db = drizzleNeon(this.pool);
        this.connected = true;
        console.log('[DatabaseClient] Connected to Neon PostgreSQL Cloud (Serverless Driver)');
        return this.db;
      } catch (err) {
        console.warn('[DatabaseClient] Neon Serverless pool connection warning:', err.message);
      }
    }

    // 2. Standard pg driver
    if (pg) {
      this.pool = new pg.Pool({
        connectionString: connStr,
        ssl: { rejectUnauthorized: true },
        max: (this.config && this.config.maxConnections) || 10
      });
      this.pool.on('error', (err) => {
        console.error('[DatabaseClient] Idle pool client error:', err.message);
      });

      if (drizzleNodePg) {
        this.db = drizzleNodePg(this.pool);
      } else {
        this.db = this.pool;
      }
      this.connected = true;
      console.log('[DatabaseClient] Connected directly to Neon PostgreSQL Cloud (pg Driver)');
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
    if (this.pool && typeof this.pool.query === 'function') {
      return this.pool.query(...args);
    }
    if (this.db && typeof this.db.query === 'function') {
      return this.db.query(...args);
    }
    throw new Error('[DatabaseClient] Query failed: client not connected');
  }

  async transaction(work) {
    const current = this.transactions.getStore();
    if (current) return work(current);
    if (!this.connected) await this.connect();
    const client = await this.pool.connect();
    const onClientError = (err) => {
      console.error('[DatabaseClient] Transaction client error:', err.message);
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
    if (this.pool && typeof this.pool.end === 'function') {
      await this.pool.end();
    }
    this.connected = false;
    this.db = null;
    this.pool = null;
    console.log('[DatabaseClient] Disconnected from PostgreSQL instance');
  }
}

module.exports = { DatabaseClient };
