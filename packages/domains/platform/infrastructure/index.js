class DrizzleAuditLogRepository {
  constructor(dbClient) {
    this.db = dbClient;
  }

  _requireDb() {
    if (!this.db || typeof this.db.query !== 'function') {
      throw new Error('[DrizzleAuditLogRepository] Database client is required');
    }
    return this.db;
  }

  async save(auditLog) {
    const db = this._requireDb();
    await db.query(
      `INSERT INTO audit_logs (
        id, tenant_id, organization_id, user_id, action, entity_type, entity_id,
        ip_address, user_agent, metadata_json, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)`,
      [
        auditLog.id,
        auditLog.tenantId,
        auditLog.organizationId,
        auditLog.userId,
        auditLog.action,
        auditLog.entityType,
        auditLog.entityId,
        auditLog.props.ipAddress || null,
        auditLog.props.userAgent || null,
        JSON.stringify(auditLog.metadata),
        auditLog.createdAt
      ]
    );
    return auditLog;
  }
}

module.exports = {
  DrizzleAuditLogRepository
};
