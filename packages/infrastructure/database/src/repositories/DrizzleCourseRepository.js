const { BaseRepository } = require('./BaseRepository');
const { coursesTable } = require('../schema/academics.schema');
const { eq, and, isNull } = require('../drizzle-bridge');

class DrizzleCourseRepository extends BaseRepository {
  constructor(db, options = {}) {
    super(db);
    this.table = coursesTable;
    this._allowMemoryFallback = options.allowMemoryFallback === true || process.env.NODE_ENV !== 'production';
    if (!db && process.env.NODE_ENV === 'production') {
      throw new Error('[DrizzleCourseRepository FATAL] Database instance is required in production.');
    }
    this._courseStore = new Map();
  }

  _requireDbOrMemory() {
    if (this.db) return this.db;
    if (process.env.NODE_ENV === 'production' || !this._allowMemoryFallback) {
      throw new Error('[DrizzleCourseRepository FATAL] Database instance is required; in-memory fallback is disabled.');
    }
    return null;
  }

  static toDomain(row) {
    if (!row) return null;
    const { Course, CourseCode } = require('../domain-academics-bridge');

    const codeRes = CourseCode.create(row.code);
    if (codeRes.isFailure) return null;

    const courseRes = Course.create(
      {
        tenantId: row.tenantId || row.tenant_id,
        organizationId: row.organizationId || row.organization_id || null,
        title: row.title,
        code: codeRes.getValue(),
        slug: row.slug,
        shortDescription: row.shortDescription || row.short_description || '',
        description: row.description || '',
        thumbnailFileId: row.thumbnailFileId || row.thumbnail_file_id || null,
        thumbnailUrl: row.thumbnailUrl || row.thumbnail_url || row.storage_url || null,
        level: row.level || 'ALL_LEVELS',
        language: row.language || 'en',
        visibility: row.visibility || 'PUBLIC',
        priceCents: row.priceCents ?? row.price_cents,
        credits: row.credits !== undefined ? row.credits : 3,
        status: row.status || 'DRAFT',
        createdAt: row.createdAt || row.created_at,
        updatedAt: row.updatedAt || row.updated_at,
        deletedAt: row.deletedAt || row.deleted_at,
        version: row.version
      },
      row.id
    );

    return courseRes.isSuccess ? courseRes.getValue() : null;
  }

  static toPersistence(course) {
    return {
      id: course.id,
      tenantId: course.tenantId,
      organizationId: course.organizationId || null,
      title: course.title,
      code: course.code.value,
      slug: course.slug || null,
      shortDescription: course.shortDescription || null,
      description: course.description || null,
      thumbnailFileId: course.thumbnailFileId || null,
      level: course.level || 'ALL_LEVELS',
      language: course.language || 'en',
      visibility: course.visibility || 'PUBLIC',
      priceCents: course.priceCents,
      credits: course.credits || 3,
      status: course.status,
      createdAt: course.props.createdAt,
      updatedAt: course.props.updatedAt,
      deletedAt: course.props.deletedAt || null,
      version: course.props.version || 1
    };
  }

  async findById(id) {
    if (!id || typeof id !== 'string') return null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid) return null;

    const db = this._requireDbOrMemory();
    if (!db) {
      const raw = this._courseStore.get(id);
      return raw ? DrizzleCourseRepository.toDomain(raw) : null;
    }
    if (typeof db.query === 'function') {
      const res = await db.query(`
        SELECT c.*, CASE WHEN m.storage_key IS NOT NULL THEN '/uploads/' || m.storage_key END as thumbnail_url
        FROM courses c
        LEFT JOIN media_assets m ON c.thumbnail_file_id = m.id AND m.tenant_id = c.tenant_id AND m.deleted_at IS NULL
        WHERE c.id = $1 AND c.deleted_at IS NULL
        LIMIT 1
      `, [id]);
      return res.rows[0] ? DrizzleCourseRepository.toDomain(res.rows[0]) : null;
    }
    if (db.select) {
      const rows = await db
        .select()
        .from(this.table)
        .where(and(eq(this.table.id, id), isNull(this.table.deletedAt)))
        .limit(1);
      return rows[0] ? DrizzleCourseRepository.toDomain(rows[0]) : null;
    }
    return null;
  }

  async findByCode(tenantId, codeStr) {
    const upperCode = codeStr.toUpperCase();
    const db = this._requireDbOrMemory();
    if (!db) {
      for (const raw of this._courseStore.values()) {
        if (raw.tenantId === tenantId && raw.code?.toUpperCase() === upperCode && !raw.deletedAt) {
          return DrizzleCourseRepository.toDomain(raw);
        }
      }
      return null;
    }
    if (typeof db.query === 'function') {
      const res = await db.query(`
        SELECT c.*, CASE WHEN m.storage_key IS NOT NULL THEN '/uploads/' || m.storage_key END as thumbnail_url
        FROM courses c
        LEFT JOIN media_assets m ON c.thumbnail_file_id = m.id AND m.tenant_id = c.tenant_id AND m.deleted_at IS NULL
        WHERE c.tenant_id = $1 AND UPPER(c.code) = $2 AND c.deleted_at IS NULL
        LIMIT 1
      `, [tenantId, upperCode]);
      return res.rows[0] ? DrizzleCourseRepository.toDomain(res.rows[0]) : null;
    }
    if (db.select) {
      const rows = await db
        .select()
        .from(this.table)
        .where(
          and(
            eq(this.table.tenantId, tenantId),
            eq(this.table.code, upperCode),
            isNull(this.table.deletedAt)
          )
        )
        .limit(1);
      return rows[0] ? DrizzleCourseRepository.toDomain(rows[0]) : null;
    }
    return null;
  }

  async listPublic({ tenantId = null, level = null, search = null, limit, offset }) {
    const filters = `FROM courses c
      JOIN tenants t ON t.id = c.tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL
      WHERE c.deleted_at IS NULL AND c.visibility = 'PUBLIC' AND c.status IN ('PUBLISHED', 'ACTIVE')
        AND ($1::uuid IS NULL OR c.tenant_id = $1)
        AND ($2::text IS NULL OR c.level = $2)
        AND ($3::text IS NULL OR strpos(lower(concat_ws(' ', c.title, c.code, c.short_description, c.description)), lower($3)) > 0)`;
    const params = [tenantId, level, search];
    const [page, institutions] = await Promise.all([
      this.db.query(
        `SELECT c.*, t.name AS tenant_name, t.slug AS tenant_slug,
                (SELECT '/uploads/' || m.storage_key FROM media_assets m
                 WHERE m.id = c.thumbnail_file_id AND m.tenant_id = c.tenant_id AND m.deleted_at IS NULL) AS thumbnail_url
         ${filters} ORDER BY c.created_at DESC, c.id ASC LIMIT $4 OFFSET $5`,
        [...params, limit, offset]
      ),
      this.db.query(
        `SELECT t.id, t.name, t.slug, count(*)::int AS "courseCount"
         ${filters} GROUP BY t.id, t.name, t.slug ORDER BY t.name, t.id`,
        params
      )
    ]);
    return {
      courses: page.rows.map((row) => ({
        course: DrizzleCourseRepository.toDomain(row),
        institution: { id: row.tenant_id, name: row.tenant_name, slug: row.tenant_slug }
      })).filter((entry) => entry.course),
      institutions: institutions.rows,
      count: institutions.rows.reduce((total, institution) => total + institution.courseCount, 0)
    };
  }

  async findPublicByCodeOrSlug(key, tenantId = null) {
    const { Course } = require('../domain-academics-bridge');
    const { rows } = await this.db.query(
      `SELECT c.*,
         (SELECT '/uploads/' || m.storage_key FROM media_assets m
          WHERE m.id = c.thumbnail_file_id AND m.tenant_id = c.tenant_id AND m.deleted_at IS NULL) AS thumbnail_url
       FROM courses c
       JOIN tenants t ON t.id = c.tenant_id AND t.status = 'ACTIVE' AND t.deleted_at IS NULL
       WHERE c.deleted_at IS NULL AND c.visibility = 'PUBLIC' AND c.status IN ('PUBLISHED', 'ACTIVE')
         AND ($2::uuid IS NULL OR c.tenant_id = $2)
         AND (lower(c.slug) = lower($1) OR upper(c.code) = upper($1)
           OR trim(both '-' from regexp_replace(lower(COALESCE(c.slug, c.title)), '[^a-z0-9]+', '-', 'g')) = $3)
       ORDER BY c.created_at DESC, c.id ASC LIMIT 1`,
      [key, tenantId, Course.slugify(key)]
    );
    return DrizzleCourseRepository.toDomain(rows[0]);
  }

  async findByTenantId(tenantId) {
    if (!this.db) {
      const results = [];
      for (const raw of this._courseStore.values()) {
        if ((!tenantId || raw.tenantId === tenantId) && !raw.deletedAt) {
          results.push(DrizzleCourseRepository.toDomain(raw));
        }
      }
      return results.filter(Boolean);
    }
    const db = this.db;
    if (typeof db.query === 'function') {
      const queryStr = tenantId 
        ? `SELECT c.*, CASE WHEN m.storage_key IS NOT NULL THEN '/uploads/' || m.storage_key END as thumbnail_url
           FROM courses c
           LEFT JOIN media_assets m ON c.thumbnail_file_id = m.id AND m.tenant_id = c.tenant_id AND m.deleted_at IS NULL
           WHERE c.tenant_id = $1 AND c.deleted_at IS NULL
           ORDER BY c.created_at DESC`
        : `SELECT c.*, CASE WHEN m.storage_key IS NOT NULL THEN '/uploads/' || m.storage_key END as thumbnail_url
           FROM courses c
           LEFT JOIN media_assets m ON c.thumbnail_file_id = m.id AND m.tenant_id = c.tenant_id AND m.deleted_at IS NULL
           WHERE c.deleted_at IS NULL
           ORDER BY c.created_at DESC`;
      const params = tenantId ? [tenantId] : [];
      const res = await db.query(queryStr, params);
      return res.rows.map(r => DrizzleCourseRepository.toDomain(r)).filter(Boolean);
    }
    if (db.select) {
      const rows = await db
        .select()
        .from(this.table)
        .where(
          tenantId
            ? and(eq(this.table.tenantId, tenantId), isNull(this.table.deletedAt))
            : isNull(this.table.deletedAt)
        );
      return rows.map(r => DrizzleCourseRepository.toDomain(r)).filter(Boolean);
    }
    return [];
  }

  async save(course) {
    const raw = DrizzleCourseRepository.toPersistence(course);
    this._courseStore.set(course.id, raw);
    if (!this.db) {
      return course;
    }
    const db = this.db;
    if (typeof db.query === 'function') {
      await db.query(`
        INSERT INTO courses (
          id, tenant_id, organization_id, code, title, slug, short_description,
          description, thumbnail_file_id, level, language, visibility, credits,
          status, created_at, updated_at, price_cents
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          code = EXCLUDED.code,
          slug = EXCLUDED.slug,
          short_description = EXCLUDED.short_description,
          description = EXCLUDED.description,
          thumbnail_file_id = EXCLUDED.thumbnail_file_id,
          level = EXCLUDED.level,
          language = EXCLUDED.language,
          visibility = EXCLUDED.visibility,
          credits = EXCLUDED.credits,
          status = EXCLUDED.status,
          price_cents = EXCLUDED.price_cents,
          updated_at = NOW();
      `, [
        raw.id,
        raw.tenantId,
        raw.organizationId,
        raw.code,
        raw.title,
        raw.slug,
        raw.shortDescription,
        raw.description,
        raw.thumbnailFileId,
        raw.level,
        raw.language,
        raw.visibility,
        raw.credits,
        raw.status,
        raw.createdAt,
        raw.updatedAt,
        raw.priceCents
      ]);
    } else if (db.insert) {
      await db.insert(this.table).values(raw).onConflictDoUpdate({
        target: this.table.id,
        set: raw
      });
    }
    return course;
  }
}

module.exports = { DrizzleCourseRepository };
