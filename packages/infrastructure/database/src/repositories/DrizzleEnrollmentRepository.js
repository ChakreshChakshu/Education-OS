const { eq, and, desc, sql } = require('../drizzle-bridge');
const { enrollmentsTable } = require('../schema/academics.schema');
const { Enrollment } = require('../domain-learning-bridge');

async function refreshEnrollmentProgress(client, studentUserId, lessonModuleId) {
  const { rows } = await client.query(
    `SELECT e.id, e.course_id
     FROM enrollments e
     JOIN lesson_modules m ON m.course_id = e.course_id
     WHERE m.id = $1 AND e.student_user_id = $2 AND e.status = 'ACTIVE'
     ORDER BY e.id FOR UPDATE OF e`,
    [lessonModuleId, studentUserId]
  );
  if (!rows.length) return;

  const enrollmentIds = rows.map((row) => row.id);
  // Read after obtaining the enrollment lock so another completed lesson is visible.
  await client.query(
    `UPDATE enrollments SET progress_percentage = (
       SELECT COALESCE(round(100.0 * count(p.id) / NULLIF(count(m.id), 0)), 0)::integer
       FROM lesson_modules m
       LEFT JOIN student_progress p ON p.lesson_module_id = m.id AND p.student_user_id = $2 AND p.status = 'COMPLETED'
       WHERE m.course_id = $1 AND m.deleted_at IS NULL
     ), updated_at = NOW()
     WHERE id = ANY($3::uuid[])`,
    [rows[0].course_id, studentUserId, enrollmentIds]
  );
}

class DrizzleEnrollmentRepository {
  constructor(db) {
    this.db = db;
    this.table = enrollmentsTable;
    this._enrollmentStore = new Map();
  }

  static toDomain(raw) {
    if (!raw) return null;
    const enrollment = new Enrollment(
      {
        id: raw.id,
        tenantId: raw.tenantId || raw.tenant_id,
        studentUserId: raw.studentUserId || raw.student_user_id,
        courseId: raw.courseId || raw.course_id,
        batchId: raw.batchId || raw.batch_id || null,
        status: raw.status || 'ACTIVE',
        progressPercentage: raw.progressPercentage !== undefined ? raw.progressPercentage : (raw.progress_percentage || 0),
        enrolledAt: raw.enrolledAt ? new Date(raw.enrolledAt) : (raw.enrolled_at ? new Date(raw.enrolled_at) : new Date()),
        updatedAt: raw.updatedAt ? new Date(raw.updatedAt) : (raw.updated_at ? new Date(raw.updated_at) : new Date())
      },
      raw.id
    );

    // Attach joined metadata for UI presentation if present
    if (raw.student_name || raw.studentName) enrollment.studentName = raw.student_name || raw.studentName;
    if (raw.student_email || raw.studentEmail) enrollment.studentEmail = raw.student_email || raw.studentEmail;
    if (raw.course_title || raw.courseTitle) enrollment.courseTitle = raw.course_title || raw.courseTitle;
    if (raw.course_code || raw.courseCode) enrollment.courseCode = raw.course_code || raw.courseCode;
    if (raw.batch_name || raw.batchName) enrollment.batchName = raw.batch_name || raw.batchName;

    return enrollment;
  }

  static toPersistence(enrollment) {
    return {
      id: enrollment.id,
      tenantId: enrollment.tenantId,
      studentUserId: enrollment.studentUserId,
      courseId: enrollment.courseId,
      batchId: enrollment.batchId || null,
      status: enrollment.status,
      progressPercentage: enrollment.progressPercentage,
      enrolledAt: enrollment.enrolledAt,
      updatedAt: enrollment.updatedAt
    };
  }

  async findById(id) {
    if (!this.db) return DrizzleEnrollmentRepository.toDomain(this._enrollmentStore.get(id));

    const res = await this.db.query(
      `SELECT e.*, 
              u.name AS student_name, 
              u.email AS student_email,
              c.title AS course_title,
              c.code AS course_code,
              b.name AS batch_name
       FROM enrollments e
       LEFT JOIN users u ON u.id = e.student_user_id
       LEFT JOIN courses c ON c.id = e.course_id
       LEFT JOIN batches b ON b.id = e.batch_id
       WHERE e.id = $1 LIMIT 1`,
      [id]
    );

    return res.rows[0] ? DrizzleEnrollmentRepository.toDomain(res.rows[0]) : null;
  }

  async findByStudentAndCourse(studentUserId, courseId) {
    if (!this.db) {
      for (const raw of this._enrollmentStore.values()) {
        if (raw.studentUserId === studentUserId && raw.courseId === courseId) {
          return DrizzleEnrollmentRepository.toDomain(raw);
        }
      }
      return null;
    }

    const res = await this.db.query(
      `SELECT e.*, 
              u.name AS student_name, 
              u.email AS student_email,
              c.title AS course_title,
              c.code AS course_code,
              b.name AS batch_name
       FROM enrollments e
       LEFT JOIN users u ON u.id = e.student_user_id
       LEFT JOIN courses c ON c.id = e.course_id
       LEFT JOIN batches b ON b.id = e.batch_id
       WHERE e.student_user_id = $1 AND e.course_id = $2 LIMIT 1`,
      [studentUserId, courseId]
    );

    return res.rows[0] ? DrizzleEnrollmentRepository.toDomain(res.rows[0]) : null;
  }

  async findByTenant({ tenantId, courseId, batchId, status, search, studentUserId }) {
    if (!this.db) {
      const results = [];
      for (const raw of this._enrollmentStore.values()) {
        const tId = raw.tenantId || raw.tenant_id;
        const sId = raw.studentUserId || raw.student_user_id;
        if (tId === tenantId && (!studentUserId || sId === studentUserId)) {
          const domain = DrizzleEnrollmentRepository.toDomain(raw);
          if (domain) results.push(domain);
        }
      }
      return results;
    }


    let query = `
      SELECT e.*, 
             u.name AS student_name, 
             u.email AS student_email,
             c.title AS course_title,
             c.code AS course_code,
             b.name AS batch_name
      FROM enrollments e
      LEFT JOIN users u ON u.id = e.student_user_id
      LEFT JOIN courses c ON c.id = e.course_id
      LEFT JOIN batches b ON b.id = e.batch_id
      WHERE e.tenant_id = $1
    `;
    const params = [tenantId];
    let paramIndex = 2;

    if (studentUserId) {
      query += ` AND e.student_user_id = $${paramIndex++}`;
      params.push(studentUserId);
    }

    if (courseId) {
      query += ` AND e.course_id = $${paramIndex++}`;
      params.push(courseId);
    }

    if (batchId) {
      query += ` AND e.batch_id = $${paramIndex++}`;
      params.push(batchId);
    }

    if (status) {
      query += ` AND e.status = $${paramIndex++}`;
      params.push(status);
    }

    if (search && search.trim()) {
      const term = `%${search.trim().toLowerCase()}%`;
      query += ` AND (LOWER(u.name) LIKE $${paramIndex} OR LOWER(u.email) LIKE $${paramIndex} OR LOWER(c.title) LIKE $${paramIndex})`;
      params.push(term);
      paramIndex++;
    }

    query += ` ORDER BY e.enrolled_at DESC`;

    const res = await this.db.query(query, params);
    return (res.rows || []).map(DrizzleEnrollmentRepository.toDomain).filter(Boolean);
  }

  async createFreeEnrollment(enrollment) {
    const { id, tenantId, courseId, studentUserId } = enrollment;
    if (!this.db) {
      const existing = await this.findByStudentAndCourse(studentUserId, courseId);
      return existing || this.save(enrollment);
    }

    return this.db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [studentUserId, courseId]);
      const { rows: [available] } = await client.query(
        `SELECT c.id
         FROM courses c JOIN tenants t ON t.id = c.tenant_id
         JOIN users u ON u.id = $3 AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
         WHERE c.id = $1 AND c.tenant_id = $2 AND c.deleted_at IS NULL
           AND c.visibility = 'PUBLIC' AND c.status IN ('PUBLISHED', 'ACTIVE') AND c.price_cents = 0
           AND t.deleted_at IS NULL AND t.status = 'ACTIVE'
         FOR SHARE OF c, t, u`,
        [courseId, tenantId, studentUserId]
      );
      if (!available) return null;

      const { rows: [existing] } = await client.query(
        `SELECT * FROM enrollments WHERE student_user_id = $1 AND course_id = $2
         ORDER BY enrolled_at DESC, id LIMIT 1`,
        [studentUserId, courseId]
      );
      if (existing) return DrizzleEnrollmentRepository.toDomain(existing);

      await client.query(
        `INSERT INTO enrollments (id, tenant_id, student_user_id, course_id, status, progress_percentage)
         VALUES ($1, $2, $3, $4, 'ACTIVE', 0)`,
        [id, tenantId, studentUserId, courseId]
      );
      return enrollment;
    });
  }

  async save(enrollment) {
    const raw = DrizzleEnrollmentRepository.toPersistence(enrollment);
    if (!this.db) {
      this._enrollmentStore.set(enrollment.id, raw);
      return enrollment;
    }

    await this.db.query(
      `INSERT INTO enrollments (id, tenant_id, student_user_id, course_id, batch_id, status, progress_percentage, enrolled_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         batch_id = EXCLUDED.batch_id,
         status = EXCLUDED.status,
         progress_percentage = EXCLUDED.progress_percentage,
         updated_at = NOW()`,
      [raw.id, raw.tenantId, raw.studentUserId, raw.courseId, raw.batchId, raw.status, raw.progressPercentage, raw.enrolledAt, raw.updatedAt]
    );

    return enrollment;
  }

  async delete(id) {
    this._enrollmentStore.delete(id);
    if (!this.db) return true;

    await this.db.query('DELETE FROM enrollments WHERE id = $1', [id]);
    return true;
  }
}

module.exports = { DrizzleEnrollmentRepository, refreshEnrollmentProgress };
