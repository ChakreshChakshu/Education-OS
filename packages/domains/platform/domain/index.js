const crypto = require('node:crypto');
const { Entity, Result, ValidationError } = require('../../../core/src');

class AuditLog extends Entity {
  constructor(props, id) {
    super(id || crypto.randomUUID());
    this.props = props;
  }

  get tenantId() {
    return this.props.tenantId;
  }

  get organizationId() {
    return this.props.organizationId || null;
  }

  get userId() {
    return this.props.userId || null;
  }

  get action() {
    return this.props.action;
  }

  get entityType() {
    return this.props.entityType;
  }

  get entityId() {
    return this.props.entityId;
  }

  get metadata() {
    return this.props.metadata || {};
  }

  get createdAt() {
    return this.props.createdAt;
  }

  static create(props, id) {
    if (!props?.tenantId) return Result.fail(new ValidationError('tenantId is required for AuditLog'));
    if (!props?.action) return Result.fail(new ValidationError('action is required for AuditLog'));
    if (!props?.entityType) return Result.fail(new ValidationError('entityType is required for AuditLog'));
    if (!props?.entityId) return Result.fail(new ValidationError('entityId is required for AuditLog'));

    return Result.ok(
      new AuditLog(
        {
          tenantId: props.tenantId,
          organizationId: props.organizationId || null,
          userId: props.userId || null,
          action: String(props.action).trim(),
          entityType: String(props.entityType).trim(),
          entityId: props.entityId,
          ipAddress: props.ipAddress || null,
          userAgent: props.userAgent || null,
          metadata: props.metadata && typeof props.metadata === 'object' ? { ...props.metadata } : {},
          createdAt: props.createdAt || new Date()
        },
        id
      )
    );
  }
}

class PlatformNotification extends Entity {
  constructor(props, id) {
    super(id || crypto.randomUUID());
    this.props = props;
  }

  static create(props, id) {
    if (!props?.tenantId) return Result.fail(new ValidationError('tenantId is required for PlatformNotification'));
    if (!props?.recipient) return Result.fail(new ValidationError('recipient is required for PlatformNotification'));
    if (!props?.template) return Result.fail(new ValidationError('template is required for PlatformNotification'));

    return Result.ok(
      new PlatformNotification(
        {
          tenantId: props.tenantId,
          recipient: String(props.recipient).trim(),
          channel: props.channel || 'EMAIL',
          template: String(props.template).trim(),
          payload: props.payload && typeof props.payload === 'object' ? { ...props.payload } : {},
          status: props.status || 'PENDING',
          createdAt: props.createdAt || new Date()
        },
        id
      )
    );
  }
}

module.exports = {
  AuditLog,
  PlatformNotification
};
