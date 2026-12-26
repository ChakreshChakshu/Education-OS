const crypto = require('node:crypto');

const DOMAIN_EVENTS = Object.freeze({
  USER_REGISTERED: 'UserRegistered',
  MEDIA_UPLOADED: 'MediaUploaded',
  ENROLLMENT_CREATED: 'EnrollmentCreated',
  TEAM_MEMBER_INVITED: 'TeamMemberInvited',
  TENANT_CREATED: 'TenantCreated',
  PASSWORD_RESET_REQUESTED: 'PasswordResetRequested',
  AUDIT_LOG_RECORDED: 'AuditLogRecorded'
});

class UserCreatedEvent {
  constructor(userId, email, occurredAt = new Date()) {
    this.eventName = DOMAIN_EVENTS.USER_REGISTERED;
    this.eventId = crypto.randomUUID();
    this.userId = userId;
    this.email = email;
    this.occurredAt = occurredAt instanceof Date ? occurredAt.toISOString() : occurredAt;
  }
}

class TenantProvisionedEvent {
  constructor(tenantId, domain, occurredAt = new Date()) {
    this.eventName = DOMAIN_EVENTS.TENANT_CREATED;
    this.eventId = crypto.randomUUID();
    this.tenantId = tenantId;
    this.domain = domain;
    this.occurredAt = occurredAt instanceof Date ? occurredAt.toISOString() : occurredAt;
  }
}

function createDomainEventEnvelope({ eventName, aggregateType, aggregateId, tenantId = null, payload = {} }) {
  if (!eventName || !aggregateType || !aggregateId) {
    throw new Error('eventName, aggregateType, and aggregateId are required');
  }
  return {
    eventId: crypto.randomUUID(),
    eventName,
    aggregateType,
    aggregateId,
    tenantId,
    payload,
    occurredAt: new Date().toISOString()
  };
}

module.exports = {
  DOMAIN_EVENTS,
  UserCreatedEvent,
  TenantProvisionedEvent,
  createDomainEventEnvelope
};
