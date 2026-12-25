const test = require('node:test');
const assert = require('node:assert/strict');
const { theme, BRAND_COLORS, getStatusBadgeVariant, cn } = require('../src');

test('UI helpers expose theme tokens, badge variants, and class concatenation', () => {
  assert.equal(theme.colors.primary, BRAND_COLORS.primary);
  assert.equal(getStatusBadgeVariant('READY'), 'default');
  assert.equal(getStatusBadgeVariant('dead_letter'), 'destructive');
  assert.equal(getStatusBadgeVariant('unknown_state'), 'outline');
  assert.equal(cn('px-4', null, false, ['py-2', 'rounded-lg']), 'px-4 py-2 rounded-lg');
});
