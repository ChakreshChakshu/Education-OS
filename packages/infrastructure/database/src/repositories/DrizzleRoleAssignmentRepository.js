const { BaseRepository } = require('./BaseRepository');
const { randomUUID } = require('crypto');

const tenantRolePriority = new Map([['ADMIN', 3], ['INSTRUCTOR', 2], ['STUDENT', 1]]);

function workspaceRolePriority(role, organizationId) {
  return organizationId ? 0 : (tenantRolePriority.get(role) || 0) + 1;
}

class DrizzleRoleAssignmentRepository extends BaseRepository {
  /**
   * Assigns a named role to a user within a tenant (and optionally a specific organization).
   * Idempotent — assigning the same role twice is a no-op.
   */
  async assignRole({ userId, tenantId, organizationId = null, roleName }) {

    const roleRes = await this.db.query('SELECT id FROM roles WHERE name = $1 LIMIT 1', [roleName]);
    const role = roleRes.rows[0];
    if (!role) {
      throw new Error(`Cannot assign unknown role "${roleName}" — has seedRbacDefaults() run?`);
    }

    // Check if role assignment already exists (accounting for NULL organization_id)
    const existing = await this.db.query(
      `SELECT id, status FROM role_assignments 
       WHERE user_id = $1 AND tenant_id = $2 
         AND (organization_id = $3 OR (organization_id IS NULL AND $3 IS NULL))
         AND role_id = $4 LIMIT 1`,
      [userId, tenantId, organizationId, role.id]
    );

    if (existing.rows && existing.rows.length > 0) {
      if (existing.rows[0].status !== 'ACTIVE' && existing.rows[0].id) {
        await this.db.query(`UPDATE role_assignments SET status = 'ACTIVE' WHERE id = $1`, [existing.rows[0].id]);
      }
      return;
    }

    await this.db.query(
      `INSERT INTO role_assignments (id, user_id, tenant_id, organization_id, role_id, status)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE')`,
      [randomUUID(), userId, tenantId, organizationId, role.id]
    );
  }

  /**
   * Returns every tenant a user has a role in, with the role name resolved,
   * for populating the tenant switcher after login/registration.
   * Deduplicates by tenantId so each tenant only appears once in the workspace switcher.
   */
  async findTenantsWithRolesForUser(userId) {
    const res = await this.db.query(
      `SELECT ra.tenant_id, ra.organization_id, r.name AS role_name,
              t.name AS tenant_name, t.slug AS tenant_slug, t.settings_json
       FROM role_assignments ra
       JOIN roles r ON r.id = ra.role_id
       JOIN tenants t ON t.id = ra.tenant_id
       JOIN users u ON u.id = ra.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       WHERE ra.user_id = $1 AND ra.status = 'ACTIVE' AND t.deleted_at IS NULL AND t.status = 'ACTIVE'
       ORDER BY ra.created_at ASC`,
      [userId]
    );

    const tenantsMap = new Map();
    for (const row of res.rows) {
      const existing = tenantsMap.get(row.tenant_id);
      if (!existing || workspaceRolePriority(row.role_name, row.organization_id) >
          workspaceRolePriority(existing.role, existing.organizationId)) {
        tenantsMap.set(row.tenant_id, {
          tenantId: row.tenant_id,
          organizationId: row.organization_id,
          role: row.role_name,
          name: row.tenant_name,
          slug: row.tenant_slug,
          settings: row.settings_json || {}
        });
      }
    }
    return Array.from(tenantsMap.values());
  }

  /**
   * Checks whether a user holds a permission within a tenant, either via a
   * tenant-wide role assignment (organization_id IS NULL) or one scoped to
   * the given organization.
   */
  async hasPermission({ userId, tenantId, organizationId = null, permissionKey }) {
    const res = await this.db.query(
      `SELECT 1
       FROM role_assignments ra
       JOIN role_permissions rp ON rp.role_id = ra.role_id
       JOIN permissions p ON p.id = rp.permission_id
       JOIN tenants t ON t.id = ra.tenant_id AND t.deleted_at IS NULL AND t.status = 'ACTIVE'
       JOIN users u ON u.id = ra.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       WHERE ra.user_id = $1
         AND ra.tenant_id = $2
         AND ra.status = 'ACTIVE'
         AND (ra.organization_id IS NULL OR ra.organization_id = $3)
         AND p.key = $4
       LIMIT 1`,
      [userId, tenantId, organizationId, permissionKey]
    );
    return res.rows.length > 0;
  }

  /**
   * Lists tenant-wide staff members (ADMIN, INSTRUCTOR) for a tenant.
   */
  async listTenantStaff(tenantId) {
    const res = await this.db.query(
      `SELECT u.id AS user_id, u.name, u.email,
              CASE WHEN u.status = 'SUSPENDED' OR ra.status = 'SUSPENDED' THEN 'SUSPENDED' ELSE u.status END AS status,
              r.name AS role_name, ra.created_at AS assigned_at
       FROM role_assignments ra
       JOIN roles r ON r.id = ra.role_id
       JOIN users u ON u.id = ra.user_id
       WHERE ra.tenant_id = $1
         AND ra.organization_id IS NULL
         AND r.name IN ('ADMIN', 'INSTRUCTOR')
         AND u.deleted_at IS NULL
       ORDER BY CASE r.name WHEN 'ADMIN' THEN 1 WHEN 'INSTRUCTOR' THEN 2 ELSE 3 END, ra.created_at ASC`,
      [tenantId]
    );
    return res.rows.map((row) => ({
      userId: row.user_id,
      name: row.name,
      email: row.email,
      status: row.status,
      role: row.role_name,
      assignedAt: row.assigned_at
    }));
  }

  /**
   * Removes a role assignment for a user in a tenant.
   */
  async removeRole({ userId, tenantId, organizationId = null, roleName }) {
    const res = await this.db.query(
      `DELETE FROM role_assignments ra
       USING roles r
       WHERE ra.role_id = r.id
         AND ra.user_id = $1
         AND ra.tenant_id = $2
         AND (ra.organization_id = $3 OR (ra.organization_id IS NULL AND $3 IS NULL))
         AND r.name = $4`,
      [userId, tenantId, organizationId, roleName]
    );
    return res.rowCount > 0;
  }
}

module.exports = { DrizzleRoleAssignmentRepository };
