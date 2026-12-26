const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ApiResponse,
  isApiError,
  CreateUserDto,
  UserResponseDto,
  DOMAIN_EVENTS,
  createDomainEventEnvelope
} = require('../src');

test('ApiResponse and DTO contracts validate and serialize cleanly', () => {
  const ok = ApiResponse.success({ id: '1' }, { page: 1 });
  assert.equal(ok.success, true);
  assert.equal(isApiError(ok), false);

  const err = ApiResponse.failure('Not allowed', 'FORBIDDEN');
  assert.equal(err.success, false);
  assert.equal(err.meta.code, 'FORBIDDEN');
  assert.equal(isApiError(err), true);

  assert.throws(() => CreateUserDto.validate({ email: 'bad', password: '123' }), /valid email/);
  const dto = UserResponseDto.fromDomain({
    id: 'u-1',
    email: 'a@b.test',
    name: 'Alice',
    passwordHash: 'secret-must-not-leak',
    emailVerifiedAt: new Date()
  });
  assert.equal(dto.isVerified, true);
  assert.equal(Object.hasOwn(dto, 'passwordHash'), false);
});

test('DomainEventEnvelope builds UUID-identified envelopes', () => {
  const env = createDomainEventEnvelope({
    eventName: DOMAIN_EVENTS.TENANT_CREATED,
    aggregateType: 'Tenant',
    aggregateId: 'tenant-1',
    payload: { slug: 'acme' }
  });
  assert.ok(env.eventId);
  assert.equal(env.eventName, 'TenantCreated');
});
