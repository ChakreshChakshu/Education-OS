const { BaseRepository } = require('./BaseRepository');
const { lessonModulesTable } = require('../schema/learning.schema');
const { eq, and, isNull } = require('../drizzle-bridge');

class DrizzleLessonModuleRepository extends BaseRepository {
  constructor(db) {
    super(db);
    this.table = lessonModulesTable;
    this._moduleStore = new Map();
  }

  static toDomain(row) {
    if (!row) return null;
    const { LessonModule } = require('../domain-learning-bridge');

    let quiz = row.quizJson ?? row.quiz_json ?? row.quiz ?? null;
    if (typeof quiz === 'string') {
      try {
        quiz = JSON.parse(quiz);
      } catch {
        quiz = null;
      }
    }

    const res = LessonModule.create(
      {
        courseId: row.courseId || row.course_id,
        title: row.title,
        contentType: row.contentType || row.content_type,
        contentUrl: row.contentUrl || row.content_url,
        hlsUrl: row.hlsUrl ?? row.hls_url,
        isPreview: row.isPreview ?? row.is_preview,
        order: row.order || row.order_index || 1,
        status: row.status,
        quiz,
        createdAt: row.createdAt || row.created_at,
        updatedAt: row.updatedAt || row.updated_at,
        deletedAt: row.deletedAt || row.deleted_at,
        version: row.version
      },
      row.id
    );

    return res.isSuccess ? res.getValue() : null;
  }

  static toPersistence(module) {
    return {
      id: module.id,
      courseId: module.courseId,
      title: module.title,
      contentType: module.contentType,
      contentUrl: module.contentUrl,
      hlsUrl: module.props?.hlsUrl || null,
      isPreview: module.props?.isPreview === true,
      order: module.order,
      status: module.status,
      quiz: module.quiz || module.props?.quiz || null,
      createdAt: module.props?.createdAt || new Date(),
      updatedAt: module.props?.updatedAt || new Date(),
      deletedAt: module.props?.deletedAt,
      version: module.props?.version || 1
    };
  }

  async findById(id) {
    if (!id || typeof id !== 'string') return null;
    if (!this.db) {
      const raw = this._moduleStore.get(id);
      return raw ? DrizzleLessonModuleRepository.toDomain(raw) : null;
    }
    const db = typeof this.db.connect === 'function' ? await this.db.connect() : this.db;
    const queryFn = this.db?.query ? this.db.query.bind(this.db) : (db?.query ? db.query.bind(db) : null);
    if (queryFn) {
      const res = await queryFn('SELECT * FROM lesson_modules WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [id]);
      return res.rows[0] ? DrizzleLessonModuleRepository.toDomain(res.rows[0]) : null;
    }
    if (db.select) {
      const rows = await db
        .select()
        .from(this.table)
        .where(and(eq(this.table.id, id), isNull(this.table.deletedAt)))
        .limit(1);
      return rows[0] ? DrizzleLessonModuleRepository.toDomain(rows[0]) : null;
    }
    return null;
  }

  async findByCourseId(courseId) {
    if (!this.db) {
      const results = [];
      for (const raw of this._moduleStore.values()) {
        if (raw.courseId === courseId && !raw.deletedAt) {
          const dom = DrizzleLessonModuleRepository.toDomain(raw);
          if (dom) results.push(dom);
        }
      }
      return results;
    }
    const db = typeof this.db.connect === 'function' ? await this.db.connect() : this.db;
    const queryFn = this.db?.query ? this.db.query.bind(this.db) : (db?.query ? db.query.bind(db) : null);
    if (queryFn) {
      const res = await queryFn('SELECT * FROM lesson_modules WHERE course_id = $1 AND deleted_at IS NULL ORDER BY order_index ASC', [courseId]);
      return res.rows.map((r) => DrizzleLessonModuleRepository.toDomain(r)).filter(Boolean);
    }
    if (db.select) {
      const rows = await db
        .select()
        .from(this.table)
        .where(and(eq(this.table.courseId, courseId), isNull(this.table.deletedAt)));
      return rows.map((r) => DrizzleLessonModuleRepository.toDomain(r)).filter(Boolean);
    }
    return [];
  }

  async delete(id) {
    if (this._moduleStore.has(id)) {
      const existing = this._moduleStore.get(id);
      existing.deletedAt = new Date();
    }
    if (!this.db) return true;
    const db = typeof this.db.connect === 'function' ? await this.db.connect() : this.db;
    const queryFn = this.db?.query ? this.db.query.bind(this.db) : (db?.query ? db.query.bind(db) : null);
    if (queryFn) {
      await queryFn('UPDATE lesson_modules SET deleted_at = NOW() WHERE id = $1', [id]);
      return true;
    }
    if (db.update) {
      await db.update(this.table).set({ deletedAt: new Date() }).where(eq(this.table.id, id));
      return true;
    }
    return true;
  }

  async save(module) {
    const raw = DrizzleLessonModuleRepository.toPersistence(module);
    this._moduleStore.set(module.id, raw);
    if (!this.db) {
      return module;
    }
    const db = typeof this.db.connect === 'function' ? await this.db.connect() : this.db;
    const queryFn = this.db?.query ? this.db.query.bind(this.db) : (db?.query ? db.query.bind(db) : null);
    if (queryFn) {
      const quizJson = raw.quiz ? JSON.stringify(raw.quiz) : null;
      await queryFn(`
        INSERT INTO lesson_modules (id, course_id, title, content_type, content_url, quiz_json, order_index, status, created_at, updated_at, hls_url, is_preview)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          content_type = EXCLUDED.content_type,
          content_url = EXCLUDED.content_url,
          quiz_json = EXCLUDED.quiz_json,
          hls_url = EXCLUDED.hls_url,
          is_preview = EXCLUDED.is_preview,
          order_index = EXCLUDED.order_index,
          status = EXCLUDED.status,
          updated_at = NOW();
      `, [raw.id, raw.courseId, raw.title, raw.contentType, raw.contentUrl, quizJson, raw.order || 1, raw.status, raw.createdAt, raw.updatedAt, raw.hlsUrl, raw.isPreview]);
      return module;
    }
    if (db.insert) {
      await db.insert(this.table).values({
        id: raw.id,
        courseId: raw.courseId,
        title: raw.title,
        contentType: raw.contentType,
        contentUrl: raw.contentUrl,
        hlsUrl: raw.hlsUrl,
        isPreview: raw.isPreview,
        quizJson: raw.quiz ? JSON.stringify(raw.quiz) : null,
        orderIndex: raw.order || 1,
        status: raw.status,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
        deletedAt: raw.deletedAt
      }).onConflictDoUpdate({
        target: this.table.id,
        set: {
          title: raw.title,
          contentType: raw.contentType,
          contentUrl: raw.contentUrl,
          hlsUrl: raw.hlsUrl,
          isPreview: raw.isPreview,
          quizJson: raw.quiz ? JSON.stringify(raw.quiz) : null,
          orderIndex: raw.order || 1,
          status: raw.status,
          updatedAt: new Date()
        }
      });
    }
    return module;
  }
}

module.exports = { DrizzleLessonModuleRepository };
