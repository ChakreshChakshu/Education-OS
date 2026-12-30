const { BaseRepository } = require('./BaseRepository');
const { organizationsTable, organizationMembershipsTable } = require('../schema/identity.schema');
const { eq, and, isNull } = require('../drizzle-bridge');

class DrizzleOrganizationRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = organizationsTable;
    this.omTable = organizationMembershipsTable;
    this._orgStore = new Map();
    this._membershipStore = new Map();
  }

  static toDomain(row) {
    if (!row) return null;
    const { Organization } = require('../domain-identity-bridge');

    const orgRes = Organization.create(
      {
        tenantId: row.tenantId || row.tenant_id,
        name: row.name,
        code: row.code,
        status: row.status,
        createdAt: row.createdAt || row.created_at,
        updatedAt: row.updatedAt || row.updated_at,
        deletedAt: row.deletedAt || row.deleted_at,
        version: row.version
      },
      row.id
    );

    return orgRes.isSuccess ? orgRes.getValue() : null;
  }

  static toPersistence(organization) {
    return {
      id: organization.id,
      tenantId: organization.tenantId,
      name: organization.name,
      code: organization.code,
      status: organization.status,
      createdAt: organization.props.createdAt,
      updatedAt: organization.props.updatedAt,
      deletedAt: organization.props.deletedAt,
      version: organization.props.version || 1
    };
  }

  static membershipToDomain(row) {
    if (!row) return null;
    const { OrganizationMembership } = require('../domain-identity-bridge');
    const res = OrganizationMembership.create(
      {
        organizationId: row.organizationId || row.organization_id,
        userId: row.userId || row.user_id,
        role: row.role,
        status: row.status,
        joinedAt: row.joinedAt || row.joined_at,
        lastActiveAt: row.lastActiveAt || row.last_active_at,
        createdAt: row.createdAt || row.created_at,
        updatedAt: row.updatedAt || row.updated_at
      },
      row.id
    );
    return res.isSuccess ? res.getValue() : null;
  }

  static membershipToPersistence(membership) {
    return {
      id: membership.id,
      organizationId: membership.organizationId,
      userId: membership.userId,
      role: membership.role,
      status: membership.status,
      joinedAt: membership.props.joinedAt,
      lastActiveAt: membership.props.lastActiveAt,
      createdAt: membership.props.createdAt,
      updatedAt: membership.props.updatedAt
    };
  }

  async findById(id) {
    if (typeof this.db?.query === 'function') {
      const { rows } = await this.db.query('SELECT * FROM organizations WHERE id = $1 AND deleted_at IS NULL', [id]);
      return DrizzleOrganizationRepository.toDomain(rows[0]);
    }
    if (this.db?.select) {
      const rows = await this.db
        .select()
        .from(this.table)
        .where(and(eq(this.table.id, id), isNull(this.table.deletedAt)))
        .limit(1);
      return rows[0] ? DrizzleOrganizationRepository.toDomain(rows[0]) : null;
    }
    const raw = this._orgStore.get(id);
    return raw ? DrizzleOrganizationRepository.toDomain(raw) : null;
  }

  async findByTenantId(tenantId) {
    if (typeof this.db?.query === 'function') {
      const { rows } = await this.db.query(
        'SELECT * FROM organizations WHERE tenant_id = $1 AND deleted_at IS NULL ORDER BY created_at, id',
        [tenantId]
      );
      return rows.map(DrizzleOrganizationRepository.toDomain).filter(Boolean);
    }
    if (this.db?.select) {
      const rows = await this.db
        .select()
        .from(this.table)
        .where(and(eq(this.table.tenantId, tenantId), isNull(this.table.deletedAt)));
      return rows.map((r) => DrizzleOrganizationRepository.toDomain(r)).filter(Boolean);
    }
    const results = [];
    for (const raw of this._orgStore.values()) {
      if (raw.tenantId === tenantId && !raw.deletedAt) {
        const dom = DrizzleOrganizationRepository.toDomain(raw);
        if (dom) results.push(dom);
      }
    }
    return results;
  }

  async save(organization) {
    const raw = DrizzleOrganizationRepository.toPersistence(organization);
    if (typeof this.db?.query === 'function') {
      await this.db.query(
        `INSERT INTO organizations (id, tenant_id, name, code, status, created_at, updated_at, deleted_at, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, code = EXCLUDED.code, status = EXCLUDED.status,
           updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, version = EXCLUDED.version`,
        [raw.id, raw.tenantId, raw.name, raw.code, raw.status, raw.createdAt, raw.updatedAt, raw.deletedAt, raw.version]
      );
      return organization;
    }
    if (this.db?.insert) {
      await this.db.insert(this.table).values(raw).onConflictDoUpdate({
        target: this.table.id,
        set: raw
      });
    }
    this._orgStore.set(organization.id, raw);
    return organization;
  }

  async saveMembership(membership) {
    const raw = DrizzleOrganizationRepository.membershipToPersistence(membership);
    if (typeof this.db?.query === 'function') {
      await this.db.query(
        `INSERT INTO organization_memberships
           (id, organization_id, user_id, role, status, joined_at, last_active_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (organization_id, user_id) DO UPDATE SET
           role = EXCLUDED.role, status = EXCLUDED.status, last_active_at = EXCLUDED.last_active_at,
           updated_at = EXCLUDED.updated_at`,
        [raw.id, raw.organizationId, raw.userId, raw.role, raw.status, raw.joinedAt, raw.lastActiveAt, raw.createdAt, raw.updatedAt]
      );
      return membership;
    }
    if (this.db?.insert) {
      await this.db.insert(this.omTable).values(raw).onConflictDoUpdate({
        target: this.omTable.id,
        set: raw
      });
    }
    this._membershipStore.set(membership.id, raw);
    return membership;
  }

  async findMembership(userId, organizationId) {
    if (typeof this.db?.query === 'function') {
      const { rows } = await this.db.query(
        'SELECT * FROM organization_memberships WHERE user_id = $1 AND organization_id = $2 LIMIT 1',
        [userId, organizationId]
      );
      return DrizzleOrganizationRepository.membershipToDomain(rows[0]);
    }
    if (this.db?.select) {
      const rows = await this.db
        .select()
        .from(this.omTable)
        .where(and(eq(this.omTable.userId, userId), eq(this.omTable.organizationId, organizationId)))
        .limit(1);
      return rows[0] ? DrizzleOrganizationRepository.membershipToDomain(rows[0]) : null;
    }
    for (const raw of this._membershipStore.values()) {
      if (raw.userId === userId && raw.organizationId === organizationId) {
        return DrizzleOrganizationRepository.membershipToDomain(raw);
      }
    }
    return null;
  }
}

module.exports = { DrizzleOrganizationRepository };
