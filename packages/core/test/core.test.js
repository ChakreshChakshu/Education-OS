const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Result,
  Entity,
  AggregateRoot,
  ValueObject,
  NotFoundError,
  ValidationError,
  ForbiddenError
} = require('../src');

test('Result encapsulates ok/fail outcomes and combine behavior', () => {
  const ok = Result.ok(42);
  assert.equal(ok.isSuccess, true);
  assert.equal(ok.getValue(), 42);

  const fail = Result.fail('bad input');
  assert.equal(fail.isFailure, true);
  assert.throws(() => fail.getValue(), /Cant retrieve the value/);

  assert.equal(Result.combine([ok, Result.ok('yes')]).isSuccess, true);
  assert.equal(Result.combine([ok, fail]).isFailure, true);
});

test('Entity, AggregateRoot, ValueObject, and typed AppErrors work as expected', () => {
  class EmailVO extends ValueObject {}
  assert.equal(new EmailVO({ value: 'a@b.test' }).equals(new EmailVO({ value: 'a@b.test' })), true);
  assert.equal(new EmailVO({ value: 'a@b.test' }).equals(new EmailVO({ value: 'c@d.test' })), false);

  const e1 = new Entity('id-1');
  const e2 = new Entity('id-1');
  assert.equal(e1.equals(e2), true);

  const agg = new AggregateRoot('agg-1');
  agg.addDomainEvent({ name: 'Created' });
  assert.equal(agg.domainEvents.length, 1);
  agg.clearEvents();
  assert.equal(agg.domainEvents.length, 0);

  assert.equal(new NotFoundError().statusCode, 404);
  assert.equal(new ValidationError('bad', { field: 'email' }).statusCode, 400);
  assert.equal(new ForbiddenError().statusCode, 403);
});
