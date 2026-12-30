const { refreshEnrollmentProgress } = require('./DrizzleEnrollmentRepository');
const { randomUUID } = require('node:crypto');
const { BaseRepository } = require('./BaseRepository');
const { quizSubmissionsTable } = require('../schema/learning.schema');
const { eq } = require('../drizzle-bridge');

class DrizzleQuizSubmissionRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = quizSubmissionsTable;
    this._submissionStore = new Map();
  }

  static toDomain(row) {
    if (!row) return null;
    const { QuizSubmission, Score } = require('../domain-learning-bridge');

    const scoreRes = Score.create(row.score);
    if (scoreRes.isFailure) return null;

    const res = QuizSubmission.create(
      {
        studentUserId: row.studentUserId || row.student_user_id,
        lessonModuleId: row.lessonModuleId || row.lesson_module_id,
        score: scoreRes.getValue(),
        passed: row.passed,
        submittedAt: row.submittedAt || row.submitted_at,
        createdAt: row.createdAt || row.created_at
      },
      row.id
    );

    return res.isSuccess ? res.getValue() : null;
  }

  static toPersistence(submission) {
    return {
      id: submission.id,
      studentUserId: submission.studentUserId,
      lessonModuleId: submission.lessonModuleId,
      score: submission.score.value,
      passed: submission.passed,
      submittedAt: submission.props.submittedAt,
      createdAt: submission.props.createdAt
    };
  }

  async startAttempt({ studentUserId, lessonModuleId, quiz, maxAttempts, timeLimitMinutes }) {
    return this.db.transaction(async (client) => {
      const scope = [studentUserId, lessonModuleId];
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', scope);
      const { rows: [count] } = await client.query(
        `SELECT (
           (SELECT count(*) FROM quiz_attempts WHERE student_user_id = $1 AND lesson_module_id = $2) +
           (SELECT count(*) FROM quiz_submissions s
            WHERE s.student_user_id = $1 AND s.lesson_module_id = $2
              AND NOT EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.id = s.id))
         ) AS used`,
        scope
      );
      const { rows: [active] } = await client.query(
        `SELECT id, quiz, started_at, expires_at, statement_timestamp() AS server_now
         FROM quiz_attempts
         WHERE student_user_id = $1 AND lesson_module_id = $2 AND receipt IS NULL
           AND (expires_at IS NULL OR expires_at > statement_timestamp())
         ORDER BY started_at DESC LIMIT 1`,
        scope
      );
      const used = Number(count.used);
      if (active) return { ...active, attemptsUsed: used };
      if (maxAttempts > 0 && used >= maxAttempts) return null;

      const { rows: [attempt] } = await client.query(
        `INSERT INTO quiz_attempts (student_user_id, lesson_module_id, id, quiz, expires_at)
         VALUES ($1, $2, $3, $4::jsonb,
           CASE WHEN $5::double precision > 0
             THEN statement_timestamp() + $5::double precision * INTERVAL '1 minute' END)
         RETURNING id, started_at, expires_at, statement_timestamp() AS server_now`,
        [...scope, randomUUID(), JSON.stringify(quiz), timeLimitMinutes]
      );
      return { ...attempt, quiz, attemptsUsed: used + 1 };
    });
  }

  async findAttempt({ attemptId, studentUserId, lessonModuleId }) {
    const { rows } = await this.db.query(
      `SELECT quiz, receipt, expires_at <= clock_timestamp() AS expired
       FROM quiz_attempts WHERE id = $1 AND student_user_id = $2 AND lesson_module_id = $3`,
      [attemptId, studentUserId, lessonModuleId]
    );
    return rows[0];
  }

  async completeAttempt({ receipt, batchId }) {
    const { id, studentUserId, lessonModuleId, score, passed } = receipt;
    return this.db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [studentUserId, lessonModuleId]);
      const { rows } = await client.query(
        `WITH completed AS (
           UPDATE quiz_attempts SET receipt = $4::jsonb
           WHERE id = $1 AND student_user_id = $2 AND lesson_module_id = $3 AND receipt IS NULL
             AND (expires_at IS NULL OR expires_at > clock_timestamp())
           RETURNING id
         ), graded AS (
           INSERT INTO quiz_submissions (id, student_user_id, lesson_module_id, score, passed)
           SELECT id, $2, $3, $5, $6 FROM completed
           RETURNING passed
         ), advanced AS (
           UPDATE student_progress
           SET status = 'COMPLETED', batch_id = $7, completed_at = statement_timestamp(),
               updated_at = statement_timestamp()
           WHERE student_user_id = $2 AND lesson_module_id = $3 AND status <> 'COMPLETED'
             AND EXISTS (SELECT 1 FROM graded WHERE passed)
           RETURNING id
         ), new_progress AS (
           INSERT INTO student_progress (id, student_user_id, lesson_module_id, batch_id)
           SELECT $8, $2, $3, $7 FROM graded WHERE passed
             AND NOT EXISTS (
               SELECT 1 FROM student_progress WHERE student_user_id = $2 AND lesson_module_id = $3
             )
         )
         SELECT id FROM completed`,
        [id, studentUserId, lessonModuleId, JSON.stringify(receipt), score, passed, batchId || null, randomUUID()]
      );
      if (rows.length > 0 && passed) await refreshEnrollmentProgress(client, studentUserId, lessonModuleId);
      return rows.length > 0;
    });
  }

  async findById(id) {
    if (typeof this.db?.query === 'function') {
      const { rows } = await this.db.query('SELECT * FROM quiz_submissions WHERE id = $1', [id]);
      return DrizzleQuizSubmissionRepository.toDomain(rows[0]);
    }
    if (this.db && this.db.select) {
      const rows = await this.db.select().from(this.table).where(eq(this.table.id, id)).limit(1);
      return rows[0] ? DrizzleQuizSubmissionRepository.toDomain(rows[0]) : null;
    }
    const raw = this._submissionStore.get(id);
    return raw ? DrizzleQuizSubmissionRepository.toDomain(raw) : null;
  }

  async save(submission) {
    const raw = DrizzleQuizSubmissionRepository.toPersistence(submission);
    if (typeof this.db?.query === 'function') {
      await this.db.query(
        `INSERT INTO quiz_submissions (id, student_user_id, lesson_module_id, score, passed, submitted_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [raw.id, raw.studentUserId, raw.lessonModuleId, raw.score, raw.passed, raw.submittedAt, raw.createdAt]
      );
      return submission;
    }
    if (this.db && this.db.insert) {
      await this.db.insert(this.table).values(raw).onConflictDoUpdate({
        target: this.table.id,
        set: raw
      });
    }
    this._submissionStore.set(submission.id, raw);
    return submission;
  }
}

module.exports = { DrizzleQuizSubmissionRepository };
