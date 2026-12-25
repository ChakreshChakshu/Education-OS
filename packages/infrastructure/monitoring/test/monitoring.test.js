const test = require('node:test');
const assert = require('node:assert/strict');
const {
  incrementCounter,
  setGauge,
  observeHistogram,
  trackMetric,
  trackException,
  registerExceptionHook,
  getMetricsSnapshot,
  renderPrometheusMetrics,
  resetMetrics
} = require('../src');

test('Monitoring collects counters, gauges, histograms, and renders Prometheus metrics', () => {
  resetMetrics();
  incrementCounter('eos_requests_total', { route: '/health' }, 3);
  setGauge('eos_active_workers', {}, 2);
  trackMetric('eos_custom_gauge', 5, { env: 'test' });
  observeHistogram('eos_latency_seconds', { op: 'query' }, 0.25);

  const snapshot = getMetricsSnapshot();
  assert.equal(snapshot.counters.length, 1);
  assert.equal(snapshot.gauges.length, 2);
  assert.equal(snapshot.histograms.length, 1);

  const prom = renderPrometheusMetrics();
  assert.match(prom, /eos_requests_total\{route="\/health"\} 3/);
  assert.match(prom, /eos_active_workers 2/);
  assert.match(prom, /eos_custom_gauge\{env="test"\} 5/);
  assert.match(prom, /eos_latency_seconds_sum\{op="query"\} 0\.25/);
});

test('trackException increments error counter and invokes hooks safely', () => {
  resetMetrics();
  let captured = null;
  const off = registerExceptionHook((err, ctx) => {
    captured = { err: err.message, component: ctx.component };
  });

  try {
    trackException(new Error('Crash'), { component: 'test-suite' });
    assert.deepEqual(captured, { err: 'Crash', component: 'test-suite' });
  } finally {
    off();
  }
});
