const LEVELS = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60
};

const SENSITIVE_KEY_RE = /(password|passphrase|secret|token|apikey|api_key|authorization|cookie|credential|privatekey|private_key)/i;

function serializeError(err) {
  return {
    name: err.name || 'Error',
    message: err.message || String(err),
    ...(err.code !== undefined ? { code: err.code } : {}),
    ...(err.statusCode !== undefined ? { statusCode: err.statusCode } : {}),
    ...(err.stack ? { stack: err.stack } : {})
  };
}

function sanitize(value, seen = new WeakSet(), depth = 0) {
  if (value === null || value === undefined) return value;
  const type = typeof value;
  if (type === 'string' || type === 'number' || type === 'boolean') return value;
  if (type === 'bigint') return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Error) return serializeError(value);
  if (depth >= 6) return '[MaxDepth]';
  if (type !== 'object') return String(value);

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitize(item, seen, depth + 1));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = sanitize(val, seen, depth + 1);
    }
  }
  return out;
}

class Logger {
  constructor(options = {}) {
    this.service = options.service || process.env.SERVICE_NAME || 'eos';
    const configuredLevel = String(options.level || process.env.LOG_LEVEL || 'info').toLowerCase();
    this.level = Object.prototype.hasOwnProperty.call(LEVELS, configuredLevel) ? configuredLevel : 'info';
    this.bindings = options.bindings && typeof options.bindings === 'object' ? { ...options.bindings } : {};
    this.stdout = options.stdout || process.stdout;
    this.stderr = options.stderr || process.stderr;
  }

  child(bindings = {}) {
    return new Logger({
      service: this.service,
      level: this.level,
      bindings: { ...this.bindings, ...bindings },
      stdout: this.stdout,
      stderr: this.stderr
    });
  }

  _shouldLog(levelName) {
    const target = LEVELS[levelName] ?? LEVELS.info;
    const threshold = LEVELS[this.level] ?? LEVELS.info;
    return target >= threshold;
  }

  _normalizeArgs(first, rest) {
    let message = '';
    const meta = {};

    if (typeof first === 'string') {
      message = first;
    } else if (first instanceof Error) {
      message = first.message;
      meta.err = serializeError(first);
    } else if (first && typeof first === 'object') {
      Object.assign(meta, first);
    } else if (first !== undefined) {
      message = String(first);
    }

    for (let i = 0; i < rest.length; i++) {
      const item = rest[i];
      if (item === undefined) continue;
      if (!message && typeof item === 'string') {
        message = item;
      } else if (item instanceof Error) {
        meta.err = serializeError(item);
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        Object.assign(meta, item);
      } else if (typeof item === 'string') {
        meta.details = meta.details ? `${meta.details} ${item}` : item;
      } else {
        meta[`arg${i}`] = item;
      }
    }

    return {
      message,
      meta: sanitize(meta)
    };
  }

  _emit(levelName, first, ...rest) {
    if (!this._shouldLog(levelName)) return;
    const { message, meta } = this._normalizeArgs(first, rest);
    const payload = {
      timestamp: new Date().toISOString(),
      level: levelName.toUpperCase(),
      service: this.service,
      pid: process.pid,
      ...sanitize(this.bindings),
      ...meta,
      message
    };

    const line = `${JSON.stringify(payload)}\n`;
    const targetStream = (levelName === 'error' || levelName === 'fatal') ? this.stderr : this.stdout;
    targetStream.write(line);
  }

  trace(message, ...meta) {
    this._emit('trace', message, ...meta);
  }

  debug(message, ...meta) {
    this._emit('debug', message, ...meta);
  }

  info(message, ...meta) {
    this._emit('info', message, ...meta);
  }

  warn(message, ...meta) {
    this._emit('warn', message, ...meta);
  }

  error(message, ...meta) {
    this._emit('error', message, ...meta);
  }

  fatal(message, ...meta) {
    this._emit('fatal', message, ...meta);
  }
}

function createLogger(options = {}) {
  return new Logger(options);
}

module.exports = { Logger, createLogger, sanitize, LEVELS };
