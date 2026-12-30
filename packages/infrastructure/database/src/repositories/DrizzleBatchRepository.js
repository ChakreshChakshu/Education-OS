const { BaseRepository } = require('./BaseRepository');
const { batchesTable } = require('../schema/academics.schema');
const { eq, and, isNull } = require('../drizzle-bridge');

class DrizzleBatchRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = batchesTable;
    this._batchStore = new Map();
  }

  static toDomain(row) {
    if (!row) return null;
    const { Batch, AcademicTerm } = require('../domain-academics-bridge');

    let termVo = null;
    if (row.term) {
      const termRes = AcademicTerm.create(row.term);
      if (termRes.isSuccess) termVo = termRes.getValue();
    }

    const batchRes = Batch.create(
      {
        courseId: row.courseId || row.course_id,
        name: row.name,
        term: termVo,
        capacity: row.capacity,
        instructorUserId: row.instructorUserId || row.instructor_user_id,
        startDate: row.startDate || row.start_date,
        endDate: row.endDate || row.end_date,
        status: row.status,
        createdAt: row.createdAt || row.created_at,
        updatedAt: row.updatedAt || row.updated_at,
        deletedAt: row.deletedAt || row.deleted_at,
        version: row.version
      },
      row.id
    );

    return batchRes.isSuccess ? batchRes.getValue() : null;
  }

  static toPersistence(batch) {
    return {
      id: batch.id,
      courseId: batch.courseId,
      name: batch.name,
      term: batch.term ? batch.term.value : null,
      capacity: batch.capacity,
      instructorUserId: batch.instructorUserId,
      startDate: batch.props.startDate,
      endDate: batch.props.endDate,
      status: batch.status,
      createdAt: batch.props.createdAt,
      updatedAt: batch.props.updatedAt,
      deletedAt: batch.props.deletedAt,
      version: batch.props.version || 1
    };
  }

  async findById(id) {
    if (typeof this.db?.query === 'function') {
      const { rows } = await this.db.query('SELECT * FROM batches WHERE id = $1 AND deleted_at IS NULL', [id]);
      return DrizzleBatchRepository.toDomain(rows[0]);
    }
    if (this.db?.select) {
      const rows = await this.db.select().from(this.table)
        .where(and(eq(this.table.id, id), isNull(this.table.deletedAt))).limit(1);
      return DrizzleBatchRepository.toDomain(rows[0]);
    }
    const raw = this._batchStore.get(id);
    return raw && !raw.deletedAt ? DrizzleBatchRepository.toDomain(raw) : null;
  }

  async findByCourseId(courseId) {
    if (typeof this.db?.query === 'function') {
      const { rows } = await this.db.query(
        'SELECT * FROM batches WHERE course_id = $1 AND deleted_at IS NULL ORDER BY created_at, id',
        [courseId]
      );
      return rows.map(DrizzleBatchRepository.toDomain).filter(Boolean);
    }
    if (this.db?.select) {
      const rows = await this.db.select().from(this.table)
        .where(and(eq(this.table.courseId, courseId), isNull(this.table.deletedAt)));
      return rows.map(DrizzleBatchRepository.toDomain).filter(Boolean);
    }
    return [...this._batchStore.values()].filter((row) => row.courseId === courseId && !row.deletedAt)
      .map(DrizzleBatchRepository.toDomain).filter(Boolean);
  }

  async save(batch) {
    const raw = DrizzleBatchRepository.toPersistence(batch);
    if (typeof this.db?.query === 'function') {
      await this.db.query(
        `INSERT INTO batches
           (id, course_id, name, term, capacity, instructor_user_id, start_date, end_date,
            status, created_at, updated_at, deleted_at, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, term = EXCLUDED.term, capacity = EXCLUDED.capacity,
           instructor_user_id = EXCLUDED.instructor_user_id, start_date = EXCLUDED.start_date,
           end_date = EXCLUDED.end_date, status = EXCLUDED.status, updated_at = EXCLUDED.updated_at,
           deleted_at = EXCLUDED.deleted_at, version = EXCLUDED.version`,
        [raw.id, raw.courseId, raw.name, raw.term, raw.capacity, raw.instructorUserId, raw.startDate,
          raw.endDate, raw.status, raw.createdAt, raw.updatedAt, raw.deletedAt, raw.version]
      );
    } else if (this.db?.insert) {
      await this.db.insert(this.table).values(raw).onConflictDoUpdate({ target: this.table.id, set: raw });
    } else {
      this._batchStore.set(batch.id, raw);
    }
    return batch;
  }
}

module.exports = { DrizzleBatchRepository };
