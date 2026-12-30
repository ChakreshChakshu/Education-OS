const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { DatabaseClient } = require('../client');

async function runMigrations(db) {
  const journal = JSON.parse(await readFile(path.join(__dirname, 'meta/_journal.json'), 'utf8'));
  const migrations = await Promise.all(journal.entries.map(async ({ tag, when }) => {
    const rawSql = await readFile(path.join(__dirname, `${tag}.sql`), 'utf8');
    const sql = rawSql.replace(/\r\n/g, '\n');
    return {
      tag,
      when,
      sql,
      hash: createHash('sha256').update(sql).digest('hex'),
      rawHash: createHash('sha256').update(rawSql).digest('hex')
    };
  }));

  await db.transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('educationos.schema'))");
    await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
    await client.query(`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at BIGINT NOT NULL UNIQUE
    )`);
    const { rows } = await client.query('SELECT hash, created_at FROM drizzle.__drizzle_migrations');
    const installed = new Map(rows.map((row) => [Number(row.created_at), row.hash]));
    for (const migration of migrations) {
      const appliedHash = installed.get(migration.when);
      if (appliedHash) {
        if (appliedHash !== migration.hash && appliedHash !== migration.rawHash) {
          throw new Error(`Applied migration changed: ${migration.tag}`);
        }
        continue;
      }
      for (const sql of migration.sql.split('--> statement-breakpoint')) {
        if (sql.trim()) await client.query(sql);
      }
      await client.query('INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
        [migration.hash, migration.when]);
    }
  });
}

async function migrateFromEnvironment() {
  const db = new DatabaseClient();
  try {
    await runMigrations(db);
    console.log('Database migrations applied.');
  } catch (error) {
    console.error('Database migration failed:', error.message);
    process.exitCode = 1;
  } finally {
    await db.disconnect();
  }
}

module.exports = { runMigrations, migrateFromEnvironment };
