const crypto = require('crypto');
const { BaseRepository } = require('./BaseRepository');
const { gradeItemTable } = require('../schema/learning.schema');

class DrizzleGradeItemRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = gradeItemTable;
    this._store = new Map();
  }

  static toDto(row) {
    if (!row) return null;
    return {
      id: row.id,
      tenantId: row.tenantId || row.tenant_id,
      organizationId: row.organizationId || row.organization_id || null,
      courseId: row.courseId || row.course_id,
      itemType: row.itemType || row.item_type,
      sourceRefType: row.sourceRefType || row.source_ref_type || 'lesson_module',
      sourceRefId: row.sourceRefId || row.source_ref_id,
      title: row.title,
      maxMarks: Number(row.maxMarks !== undefined ? row.maxMarks : row.max_marks),
      passingType: row.passingType || row.passing_type || 'percentage',
      passingValue: Number(row.passingValue !== undefined ? row.passingValue : row.passing_value),
      scoringPolicy: row.scoringPolicy || row.scoring_policy || 'highest',
      completionRule: row.completionRule || row.completion_rule || 'pass',
      isActive: row.isActive !== undefined ? Boolean(row.isActive) : Boolean(row.is_active),
      categoryId: row.categoryId || row.category_id || null,
      weight: row.weight !== undefined && row.weight !== null ? Number(row.weight) : null,
      createdAt: row.createdAt || row.created_at,
      updatedAt: row.updatedAt || row.updated_at
    };
  }

  async findById(id) {
    if (!id) return null;
    if (!this.db) {
      const raw = this._store.get(id);
      return raw ? DrizzleGradeItemRepository.toDto(raw) : null;
    }

    const res = await this.db.query('SELECT * FROM grade_item WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? DrizzleGradeItemRepository.toDto(res.rows[0]) : null;
  }

  async findBySource(sourceRefType, sourceRefId) {
    if (!sourceRefType || !sourceRefId) return null;
    if (!this.db) {
      for (const raw of this._store.values()) {
        if (raw.sourceRefType === sourceRefType && raw.sourceRefId === sourceRefId) {
          return DrizzleGradeItemRepository.toDto(raw);
        }
      }
      return null;
    }

    const res = await this.db.query(
      'SELECT * FROM grade_item WHERE source_ref_type = $1::grade_source_ref_type AND source_ref_id = $2 LIMIT 1',
      [sourceRefType, sourceRefId]
    );
    return res.rows[0] ? DrizzleGradeItemRepository.toDto(res.rows[0]) : null;
  }

  async findByCourseId(courseId, { includeInactive = false } = {}) {
    if (!courseId) return [];
    if (!this.db) {
      const results = [];
      for (const raw of this._store.values()) {
        if (raw.courseId === courseId && (includeInactive || raw.isActive)) {
          results.push(DrizzleGradeItemRepository.toDto(raw));
        }
      }
      return results;
    }

    const sql = includeInactive
      ? 'SELECT * FROM grade_item WHERE course_id = $1 ORDER BY created_at ASC'
      : 'SELECT * FROM grade_item WHERE course_id = $1 AND is_active = true ORDER BY created_at ASC';
    const res = await this.db.query(sql, [courseId]);
    return res.rows.map((r) => DrizzleGradeItemRepository.toDto(r));
  }

  async findByCourseIds(courseIds = [], { includeInactive = false } = {}) {
    if (!Array.isArray(courseIds) || courseIds.length === 0) return [];
    if (!this.db) {
      const idSet = new Set(courseIds);
      const results = [];
      for (const raw of this._store.values()) {
        if (idSet.has(raw.courseId) && (includeInactive || raw.isActive)) {
          results.push(DrizzleGradeItemRepository.toDto(raw));
        }
      }
      return results;
    }

    const sql = includeInactive
      ? 'SELECT * FROM grade_item WHERE course_id = ANY($1::uuid[]) ORDER BY created_at ASC'
      : 'SELECT * FROM grade_item WHERE course_id = ANY($1::uuid[]) AND is_active = true ORDER BY created_at ASC';
    const res = await this.db.query(sql, [courseIds]);
    return res.rows.map((r) => DrizzleGradeItemRepository.toDto(r));
  }

  async upsertFromSource(data) {
    const id = data.id || crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      tenantId: data.tenantId,
      organizationId: data.organizationId || null,
      courseId: data.courseId,
      itemType: data.itemType || 'quiz',
      sourceRefType: data.sourceRefType || 'lesson_module',
      sourceRefId: data.sourceRefId,
      title: data.title,
      maxMarks: Number(data.maxMarks) > 0 ? Number(data.maxMarks) : 1,
      passingType: data.passingType || 'percentage',
      passingValue: data.passingValue !== undefined ? Number(data.passingValue) : 70,
      scoringPolicy: data.scoringPolicy || 'highest',
      completionRule: data.completionRule || 'pass',
      isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
      categoryId: data.categoryId || null,
      weight: data.weight !== undefined ? data.weight : null,
      createdAt: data.createdAt || now,
      updatedAt: now
    };

    if (!this.db) {
      const existing = await this.findBySource(record.sourceRefType, record.sourceRefId);
      const finalRecord = existing
        ? { ...record, id: existing.id, createdAt: existing.createdAt }
        : record;
      this._store.set(finalRecord.id, finalRecord);
      return DrizzleGradeItemRepository.toDto(finalRecord);
    }

    const res = await this.db.query(
      `INSERT INTO grade_item (
        id, tenant_id, organization_id, course_id,
        item_type, source_ref_type, source_ref_id,
        title, max_marks, passing_type, passing_value,
        scoring_policy, completion_rule, is_active,
        category_id, weight, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4,
        $5::grade_item_type, $6::grade_source_ref_type, $7,
        $8, $9, $10::grade_passing_type, $11,
        $12::grade_scoring_policy, $13::grade_completion_rule, $14,
        $15, $16, NOW(), NOW()
      )
      ON CONFLICT (source_ref_type, source_ref_id) DO UPDATE SET
        title = EXCLUDED.title,
        max_marks = EXCLUDED.max_marks,
        passing_type = EXCLUDED.passing_type,
        passing_value = EXCLUDED.passing_value,
        scoring_policy = EXCLUDED.scoring_policy,
        completion_rule = EXCLUDED.completion_rule,
        is_active = EXCLUDED.is_active,
        updated_at = NOW()
      RETURNING *`,
      [
        record.id,
        record.tenantId,
        record.organizationId,
        record.courseId,
        record.itemType,
        record.sourceRefType,
        record.sourceRefId,
        record.title,
        record.maxMarks,
        record.passingType,
        record.passingValue,
        record.scoringPolicy,
        record.completionRule,
        record.isActive,
        record.categoryId,
        record.weight
      ]
    );

    return DrizzleGradeItemRepository.toDto(res.rows[0]);
  }

  async setActiveBySource(sourceRefType, sourceRefId, isActive) {
    if (!sourceRefType || !sourceRefId) return null;
    if (!this.db) {
      const existing = await this.findBySource(sourceRefType, sourceRefId);
      if (!existing) return null;
      const updated = { ...existing, isActive: Boolean(isActive), updatedAt: new Date() };
      this._store.set(updated.id, updated);
      return DrizzleGradeItemRepository.toDto(updated);
    }

    const res = await this.db.query(
      `UPDATE grade_item
       SET is_active = $3, updated_at = NOW()
       WHERE source_ref_type = $1::grade_source_ref_type AND source_ref_id = $2
       RETURNING *`,
      [sourceRefType, sourceRefId, Boolean(isActive)]
    );
    return res.rows[0] ? DrizzleGradeItemRepository.toDto(res.rows[0]) : null;
  }
}

module.exports = { DrizzleGradeItemRepository };
