const { randomUUID } = require('node:crypto');
const { BaseRepository } = require('./BaseRepository');
const { passwordResetTokensTable } = require('../schema/auth.schema');

function rowToResetToken(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId || row.user_id,
    tokenHash: row.tokenHash || row.token_hash,
    expiresAt: row.expiresAt || row.expires_at,
    usedAt: row.usedAt || row.used_at,
    createdAt: row.createdAt || row.created_at
  };
}

class DrizzlePasswordResetTokenRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = passwordResetTokensTable;
  }

  async create({ id = randomUUID(), userId, tokenHash, expiresAt }) {
    const run = async (client) => {
      await client.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [userId]
      );
      await client.query(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [id, userId, tokenHash, expiresAt]
      );
    };

    if (typeof this.db?.transaction === 'function') {
      await this.db.transaction(run);
    } else {
      await run(this.db);
    }

    return { id, userId, tokenHash, expiresAt };
  }

  async findActiveByTokenHash(tokenHash) {
    const { rows } = await this.db.query(
      `SELECT id, user_id, token_hash, expires_at, used_at, created_at
       FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );
    return rows[0] ? rowToResetToken(rows[0]) : null;
  }

  async consumeByTokenHash(tokenHash) {
    const { rows } = await this.db.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING id, user_id`,
      [tokenHash]
    );
    return rows[0] ? rowToResetToken(rows[0]) : null;
  }
}

module.exports = { DrizzlePasswordResetTokenRepository };
