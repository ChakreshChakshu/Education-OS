const { Result, ValidationError } = require('../../../core/src');
const { AuditLog } = require('../domain');

class RecordAuditLogUseCase {
  constructor({ auditLogRepository } = {}) {
    this.auditLogRepository = auditLogRepository;
  }

  async execute(input) {
    if (!this.auditLogRepository || typeof this.auditLogRepository.save !== 'function') {
      return Result.fail(new ValidationError('auditLogRepository is required'));
    }

    const logOrError = AuditLog.create(input);
    if (logOrError.isFailure) {
      return Result.fail(logOrError.error);
    }

    const auditLog = logOrError.getValue();
    await this.auditLogRepository.save(auditLog);
    return Result.ok(auditLog);
  }
}

module.exports = {
  RecordAuditLogUseCase
};
