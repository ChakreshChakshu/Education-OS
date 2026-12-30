const { createLogger } = require('../../logger/src');

const defaultLogger = createLogger({ service: 'eos-monitoring' });

const counters = new Map();
const gauges = new Map();
const histograms = new Map();
const exceptionHooks = new Set();

function formatMetricKey(name, labels = {}) {
  const entries = Object.entries(labels || {})
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  return {
    name,
    labels: Object.fromEntries(entries),
    key: `${name}|${entries.map(([k, v]) => `${k}=${String(v)}`).join(',')}`
  };
}

function escapeLabelValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function formatPrometheusLabels(labels = {}) {
  const entries = Object.entries(labels);
  if (entries.length === 0) return '';
  return `{${entries.map(([k, v]) => `${k}="${escapeLabelValue(v)}"`).join(',')}}`;
}

function incrementCounter(name, labels = {}, delta = 1) {
  if (!name || !Number.isFinite(delta)) return;
  const spec = formatMetricKey(name, labels);
  const existing = counters.get(spec.key);
  counters.set(spec.key, {
    name: spec.name,
    labels: spec.labels,
    value: (existing?.value || 0) + delta
  });
}

function setGauge(name, labels = {}, value = 0) {
  if (!name || !Number.isFinite(value)) return;
  const spec = formatMetricKey(name, labels);
  gauges.set(spec.key, {
    name: spec.name,
    labels: spec.labels,
    value
  });
}

function observeHistogram(name, labels = {}, value = 0) {
  if (!name || !Number.isFinite(value)) return;
  const spec = formatMetricKey(name, labels);
  const existing = histograms.get(spec.key) || {
    name: spec.name,
    labels: spec.labels,
    count: 0,
    sum: 0,
    min: value,
    max: value
  };
  existing.count += 1;
  existing.sum += value;
  existing.min = Math.min(existing.min, value);
  existing.max = Math.max(existing.max, value);
  histograms.set(spec.key, existing);
}

function trackMetric(name, value, labels = {}) {
  if (Number.isFinite(value)) {
    setGauge(name, labels, value);
  }
}

function trackException(error, context = {}) {
  const err = error instanceof Error ? error : new Error(String(error || 'Unknown error'));
  incrementCounter('eos_exceptions_total', {
    component: context.component || 'unknown',
    name: err.name || 'Error'
  });
  defaultLogger.error({ component: context.component || 'unknown', ...context, err }, 'Tracked exception');
  for (const hook of exceptionHooks) {
    try {
      Promise.resolve(hook(err, context)).catch(() => {});
    } catch {
      // Never throw out of monitoring hook
    }
  }
}

function registerExceptionHook(fn) {
  if (typeof fn !== 'function') {
    throw new TypeError('Exception hook must be a function');
  }
  exceptionHooks.add(fn);
  return () => exceptionHooks.delete(fn);
}

function getMetricsSnapshot() {
  return {
    counters: Array.from(counters.values()),
    gauges: Array.from(gauges.values()),
    histograms: Array.from(histograms.values())
  };
}

function renderPrometheusMetrics() {
  const lines = [];
  const emittedTypes = new Set();

  for (const item of counters.values()) {
    if (!emittedTypes.has(`counter:${item.name}`)) {
      lines.push(`# TYPE ${item.name} counter`);
      emittedTypes.add(`counter:${item.name}`);
    }
    lines.push(`${item.name}${formatPrometheusLabels(item.labels)} ${item.value}`);
  }

  for (const item of gauges.values()) {
    if (!emittedTypes.has(`gauge:${item.name}`)) {
      lines.push(`# TYPE ${item.name} gauge`);
      emittedTypes.add(`gauge:${item.name}`);
    }
    lines.push(`${item.name}${formatPrometheusLabels(item.labels)} ${item.value}`);
  }

  for (const item of histograms.values()) {
    if (!emittedTypes.has(`summary:${item.name}`)) {
      lines.push(`# TYPE ${item.name} summary`);
      emittedTypes.add(`summary:${item.name}`);
    }
    const labelStr = formatPrometheusLabels(item.labels);
    lines.push(`${item.name}_sum${labelStr} ${item.sum}`);
    lines.push(`${item.name}_count${labelStr} ${item.count}`);
  }

  return `${lines.join('\n')}\n`;
}

function resetMetrics() {
  counters.clear();
  gauges.clear();
  histograms.clear();
}

module.exports = {
  incrementCounter,
  setGauge,
  observeHistogram,
  trackMetric,
  trackException,
  registerExceptionHook,
  getMetricsSnapshot,
  renderPrometheusMetrics,
  resetMetrics
};
