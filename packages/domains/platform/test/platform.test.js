const test = require('node:test');
const assert = require('node:assert/strict');
const { domain, application, infrastructure, presentation } = require('../index');

test('Platform domain validates AuditLog and executes RecordAuditLogUseCase cleanly', async () => {
  const invalid = domain.AuditLog.create({ action: 'course.publish' });
  assert.equal(invalid.isFailure, true);

  const queries = [];
  const repo = new infrastructure.DrizzleAuditLogRepository({
    query: async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
  });
  const useCase = new application.RecordAuditLogUseCase({ auditLogRepository: repo });

  const result = await useCase.execute({
    tenantId: 'tenant-1',
    userId: 'user-1',
    action: 'course.publish',
    entityType: 'Course',
    entityId: 'course-1',
    metadata: { version: 2 }
  });

  assert.equal(result.isSuccess, true);
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /INSERT INTO audit_logs/);
  assert.ok(presentation.createPlatformSchemas().auditLogQuerySchema);
});
