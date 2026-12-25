import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiClient } from '../lib/api.js';

test('ApiClient._fetchWithTimeout aborts stalled requests cleanly', async (t) => {
  const originalFetch = global.fetch;
  global.fetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  });
  t.after(() => { global.fetch = originalFetch; });

  await assert.rejects(
    () => ApiClient._fetchWithTimeout('http://localhost:3001/api/v1/public/courses', { timeoutMs: 25 }),
    /Request timed out after 25ms/
  );
});

test('ApiClient.getCourseProgress handles corrupt localStorage JSON and preserves errors', async (t) => {
  const originalWindow = global.window;
  const originalLocalStorage = global.localStorage;
  const originalFetch = global.fetch;

  const store = { eos_user: '{invalid-json', eos_tenant_id: 'tenant-1' };
  global.window = {};
  global.localStorage = { getItem: (k) => store[k] ?? null };
  t.after(() => {
    global.window = originalWindow;
    global.localStorage = originalLocalStorage;
    global.fetch = originalFetch;
  });

  // Corrupt eos_user does not throw SyntaxError
  const missingUserRes = await ApiClient.getCourseProgress('course-1');
  assert.equal(missingUserRes.success, false);
  assert.equal(missingUserRes.error, 'User not authenticated');
  assert.deepEqual(missingUserRes.data, { completedLessonIds: [], progressPercent: 0 });

  // Upstream failure returns error rather than hiding it silently
  global.fetch = async () => new Response(JSON.stringify({ error: 'Upstream unavailable' }), { status: 503 });
  const failRes = await ApiClient.getCourseProgress('course-1', 'user-1');
  assert.equal(failRes.success, false);
  assert.equal(failRes.error, 'Upstream unavailable');
  assert.deepEqual(failRes.data, { completedLessonIds: [], progressPercent: 0 });
});
