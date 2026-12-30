const crypto = require('crypto');
const { BaseRepository } = require('./BaseRepository');
const { scoreResultTable } = require('../schema/learning.schema');

class DrizzleScoreResultRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = scoreResultTable;
    this._store = new Map();
  }

  static toDto(row) {
    if (!row) return null;
    return {
      id: row.id,
      tenantId: row.tenantId || row.tenant_id,
      organizationId: row.organizationId || row.organization_id || null,
      courseId: row.courseId || row.course_id,
      gradeItemId: row.gradeItemId || row.grade_item_id,
      studentUserId: row.studentUserId || row.student_user_id,
      attemptNumber: Number(row.attemptNumber !== undefined ? row.attemptNumber : row.attempt_number),
      marksEarned:
        row.marksEarned !== undefined && row.marksEarned !== null
          ? Number(row.marksEarned)
          : row.marks_earned !== undefined && row.marks_earned !== null
            ? Number(row.marks_earned)
            : null,
      percentage:
        row.percentage !== undefined && row.percentage !== null ? Number(row.percentage) : null,
      passed:
        row.passed !== undefined ? row.passed : null,
      maxMarks: Number(row.maxMarks !== undefined ? row.maxMarks : row.max_marks),
      passingType: row.passingType || row.passing_type || 'percentage',
      passingValue: Number(row.passingValue !== undefined ? row.passingValue : row.passing_value),
      status: row.status,
      sourceType: row.sourceType || row.source_type || 'auto',
      contentVersion: row.contentVersion || row.content_version || null,
      submissionRefId: row.submissionRefId || row.submission_ref_id || null,
      submittedAt: row.submittedAt || row.submitted_at || null,
      gradedAt: row.gradedAt || row.graded_at || null,
      gradedByUserId: row.gradedByUserId || row.graded_by_user_id || null,
      feedback: row.feedback || null,
      supersedesId: row.supersedesId || row.supersedes_id || null,
      isCurrent: row.isCurrent !== undefined ? Boolean(row.isCurrent) : Boolean(row.is_current),
      createdAt: row.createdAt || row.created_at,
      updatedAt: row.updatedAt || row.updated_at,
      studentName: row.student_name || row.studentName || undefined,
      studentEmail: row.student_email || row.studentEmail || undefined,
      gradedByName: row.graded_by_name || row.gradedByName || undefined
    };
  }

  async findById(id) {
    if (!id) return null;
    if (!this.db) {
      const raw = this._store.get(id);
      return raw ? DrizzleScoreResultRepository.toDto(raw) : null;
    }

    const res = await this.db.query('SELECT * FROM score_result WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? DrizzleScoreResultRepository.toDto(res.rows[0]) : null;
  }

  async findByGradeItemAndStudent(gradeItemId, studentUserId) {
    if (!gradeItemId || !studentUserId) return [];
    if (!this.db) {
      const rows = [];
      for (const raw of this._store.values()) {
        if (raw.gradeItemId === gradeItemId && raw.studentUserId === studentUserId) {
          rows.push(DrizzleScoreResultRepository.toDto(raw));
        }
      }
      return rows.sort((a, b) => a.attemptNumber - b.attemptNumber || new Date(a.createdAt) - new Date(b.createdAt));
    }

    const res = await this.db.query(
      `SELECT sr.*, u.name AS graded_by_name
       FROM score_result sr
       LEFT JOIN users u ON u.id = sr.graded_by_user_id
       WHERE sr.grade_item_id = $1 AND sr.student_user_id = $2
       ORDER BY sr.attempt_number ASC, sr.created_at ASC`,
      [gradeItemId, studentUserId]
    );
    return res.rows.map((r) => DrizzleScoreResultRepository.toDto(r));
  }

  async findByCourseId(courseId) {
    if (!courseId) return [];
    if (!this.db) {
      const rows = [];
      for (const raw of this._store.values()) {
        if (raw.courseId === courseId) {
          rows.push(DrizzleScoreResultRepository.toDto(raw));
        }
      }
      return rows.sort((a, b) => a.attemptNumber - b.attemptNumber || new Date(a.createdAt) - new Date(b.createdAt));
    }

    const res = await this.db.query(
      `SELECT sr.*, stu.name AS student_name, stu.email AS student_email, gb.name AS graded_by_name
       FROM score_result sr
       LEFT JOIN users stu ON stu.id = sr.student_user_id
       LEFT JOIN users gb ON gb.id = sr.graded_by_user_id
       WHERE sr.course_id = $1
       ORDER BY sr.attempt_number ASC, sr.created_at ASC`,
      [courseId]
    );
    return res.rows.map((r) => DrizzleScoreResultRepository.toDto(r));
  }

  async findByStudentAndTenant(studentUserId, tenantId, { courseId } = {}) {
    if (!studentUserId || !tenantId) return [];
    if (!this.db) {
      const rows = [];
      for (const raw of this._store.values()) {
        if (
          raw.studentUserId === studentUserId &&
          raw.tenantId === tenantId &&
          (!courseId || raw.courseId === courseId)
        ) {
          rows.push(DrizzleScoreResultRepository.toDto(raw));
        }
      }
      return rows;
    }

    const params = [studentUserId, tenantId];
    let sql = `SELECT * FROM score_result WHERE student_user_id = $1 AND tenant_id = $2`;
    if (courseId) {
      params.push(courseId);
      sql += ` AND course_id = $3`;
    }
    sql += ` ORDER BY attempt_number ASC, created_at ASC`;

    const res = await this.db.query(sql, params);
    return res.rows.map((r) => DrizzleScoreResultRepository.toDto(r));
  }

  async findByTenantId(tenantId) {
    if (!tenantId) return [];
    if (!this.db) {
      const rows = [];
      for (const raw of this._store.values()) {
        if (raw.tenantId === tenantId) {
          rows.push(DrizzleScoreResultRepository.toDto(raw));
        }
      }
      return rows;
    }

    const res = await this.db.query(
      `SELECT * FROM score_result WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [tenantId]
    );
    return res.rows.map((r) => DrizzleScoreResultRepository.toDto(r));
  }

  async createAttemptResult(data) {
    const id = data.id || crypto.randomUUID();
    const now = new Date();

    if (!this.db) {
      const existing = await this.findByGradeItemAndStudent(data.gradeItemId, data.studentUserId);
      const maxAttempt = existing.reduce((m, r) => Math.max(m, r.attemptNumber), 0);
      const attemptNumber = data.attemptNumber || maxAttempt + 1;
      const record = {
        id,
        tenantId: data.tenantId,
        organizationId: data.organizationId || null,
        courseId: data.courseId,
        gradeItemId: data.gradeItemId,
        studentUserId: data.studentUserId,
        attemptNumber,
        marksEarned: data.marksEarned !== undefined ? data.marksEarned : null,
        percentage: data.percentage !== undefined ? data.percentage : null,
        passed: data.passed !== undefined ? data.passed : null,
        maxMarks: Number(data.maxMarks),
        passingType: data.passingType || 'percentage',
        passingValue: Number(data.passingValue),
        status: data.status || 'graded',
        sourceType: data.sourceType || 'auto',
        contentVersion: data.contentVersion || null,
        submissionRefId: data.submissionRefId || null,
        submittedAt: data.submittedAt || now,
        gradedAt: data.gradedAt !== undefined ? data.gradedAt : now,
        gradedByUserId: data.gradedByUserId || null,
        feedback: data.feedback || null,
        supersedesId: null,
        isCurrent: true,
        createdAt: now,
        updatedAt: now
      };
      this._store.set(id, record);
      return DrizzleScoreResultRepository.toDto(record);
    }

    const nextRes = await this.db.query(
      `SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
       FROM score_result
       WHERE grade_item_id = $1 AND student_user_id = $2`,
      [data.gradeItemId, data.studentUserId]
    );
    const attemptNumber = data.attemptNumber || Number(nextRes.rows[0]?.next_attempt || 1);

    const res = await this.db.query(
      `INSERT INTO score_result (
        id, tenant_id, organization_id, course_id, grade_item_id, student_user_id,
        attempt_number, marks_earned, percentage, passed,
        max_marks, passing_type, passing_value,
        status, source_type, content_version, submission_ref_id,
        submitted_at, graded_at, graded_by_user_id, feedback,
        supersedes_id, is_current, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12::grade_passing_type, $13,
        $14::score_status, $15::score_source_type, $16, $17,
        $18, $19, $20, $21,
        NULL, true, NOW(), NOW()
      )
      RETURNING *`,
      [
        id,
        data.tenantId,
        data.organizationId || null,
        data.courseId,
        data.gradeItemId,
        data.studentUserId,
        attemptNumber,
        data.marksEarned !== undefined ? data.marksEarned : null,
        data.percentage !== undefined ? data.percentage : null,
        data.passed !== undefined ? data.passed : null,
        Number(data.maxMarks),
        data.passingType || 'percentage',
        Number(data.passingValue),
        data.status || 'graded',
        data.sourceType || 'auto',
        data.contentVersion || null,
        data.submissionRefId || null,
        data.submittedAt || now,
        data.gradedAt !== undefined ? data.gradedAt : now,
        data.gradedByUserId || null,
        data.feedback || null
      ]
    );

    return DrizzleScoreResultRepository.toDto(res.rows[0]);
  }

  async createOverride({ targetScoreResultId, marksEarned, percentage, passed, gradedByUserId, feedback }) {
    const newId = crypto.randomUUID();
    const now = new Date();

    if (!this.db) {
      const target = this._store.get(targetScoreResultId);
      if (!target) return null;
      this._store.set(target.id, { ...target, isCurrent: false, updatedAt: now });
      const overrideRow = {
        ...target,
        id: newId,
        marksEarned: Number(marksEarned),
        percentage: Number(percentage),
        passed: Boolean(passed),
        status: 'graded',
        sourceType: 'override',
        gradedAt: now,
        gradedByUserId: gradedByUserId || null,
        feedback: feedback || null,
        supersedesId: target.id,
        isCurrent: true,
        createdAt: now,
        updatedAt: now
      };
      this._store.set(newId, overrideRow);
      return DrizzleScoreResultRepository.toDto(overrideRow);
    }

    // Use a dedicated client transaction so flipping is_current and inserting the override is atomic
    const pool = this.db.pool || (typeof this.db.connect === 'function' ? await (async () => { await this.db.connect(); return this.db.pool; })() : null);
    if (pool && typeof pool.connect === 'function') {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const targetRes = await client.query('SELECT * FROM score_result WHERE id = $1 FOR UPDATE', [targetScoreResultId]);
        const target = targetRes.rows[0];
        if (!target) {
          await client.query('ROLLBACK');
          return null;
        }
        await client.query('UPDATE score_result SET is_current = false, updated_at = NOW() WHERE id = $1', [target.id]);
        const insRes = await client.query(
          `INSERT INTO score_result (
            id, tenant_id, organization_id, course_id, grade_item_id, student_user_id,
            attempt_number, marks_earned, percentage, passed,
            max_marks, passing_type, passing_value,
            status, source_type, content_version, submission_ref_id,
            submitted_at, graded_at, graded_by_user_id, feedback,
            supersedes_id, is_current, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10,
            $11, $12::grade_passing_type, $13,
            'graded'::score_status, 'override'::score_source_type, $14, $15,
            $16, NOW(), $17, $18,
            $19, true, NOW(), NOW()
          )
          RETURNING *`,
          [
            newId,
            target.tenant_id,
            target.organization_id,
            target.course_id,
            target.grade_item_id,
            target.student_user_id,
            target.attempt_number,
            Number(marksEarned),
            Number(percentage),
            Boolean(passed),
            target.max_marks,
            target.passing_type,
            target.passing_value,
            target.content_version,
            target.submission_ref_id,
            target.submitted_at,
            gradedByUserId || null,
            feedback || null,
            target.id
          ]
        );
        await client.query('COMMIT');
        return DrizzleScoreResultRepository.toDto(insRes.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    throw new Error('Database pool unavailable for override transaction');
  }

  async updateStatus(scoreResultId, { status, gradedByUserId, feedback }) {
    const now = new Date();
    if (!this.db) {
      const existing = this._store.get(scoreResultId);
      if (!existing) return null;
      const updated = {
        ...existing,
        status,
        gradedByUserId: gradedByUserId !== undefined ? gradedByUserId : existing.gradedByUserId,
        feedback: feedback !== undefined ? feedback : existing.feedback,
        updatedAt: now
      };
      this._store.set(scoreResultId, updated);
      return DrizzleScoreResultRepository.toDto(updated);
    }

    const res = await this.db.query(
      `UPDATE score_result
       SET status = $2::score_status,
           graded_by_user_id = COALESCE($3, graded_by_user_id),
           feedback = COALESCE($4, feedback),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [scoreResultId, status, gradedByUserId || null, feedback !== undefined ? feedback : null]
    );
    return res.rows[0] ? DrizzleScoreResultRepository.toDto(res.rows[0]) : null;
  }
}

module.exports = { DrizzleScoreResultRepository };
