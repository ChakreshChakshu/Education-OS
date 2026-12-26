class CacheProvider {
  async get(_key) {
    throw new Error('Method not implemented.');
  }

  async set(_key, _value, _ttlSeconds) {
    throw new Error('Method not implemented.');
  }

  async delete(_key) {
    throw new Error('Method not implemented.');
  }
}

class InMemoryCacheProvider extends CacheProvider {
  constructor(options = {}) {
    super();
    this.store = new Map();
    this.maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 5000;
  }

  async get(key) {
    const item = this.store.get(key);
    if (!item) return null;

    if (item.expiry && item.expiry < Date.now()) {
      this.store.delete(key);
      return null;
    }

    return item.value;
  }

  async set(key, value, ttlSeconds = 0) {
    if (!this.store.has(key) && this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      this.store.delete(oldestKey);
    }
    const expiry = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    this.store.set(key, { value, expiry });
  }

  async delete(key) {
    this.store.delete(key);
  }
}

class RedisCacheProvider extends CacheProvider {
  constructor(options = {}) {
    super();
    this.client = options.client || null;
    this.prefix = options.prefix || 'eos:cache:';
  }

  _requireClient() {
    if (!this.client) {
      throw new Error('[RedisCacheProvider] No Redis client configured. Inject a Redis client or use InMemoryCacheProvider.');
    }
    return this.client;
  }

  _formatKey(key) {
    return `${this.prefix}${key}`;
  }

  async get(key) {
    const client = this._requireClient();
    const raw = await client.get(this._formatKey(key));
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== 'string') return raw;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  async set(key, value, ttlSeconds = 0) {
    const client = this._requireClient();
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    const fullKey = this._formatKey(key);
    if (ttlSeconds > 0) {
      return client.set(fullKey, serialized, 'EX', Math.ceil(ttlSeconds));
    }
    return client.set(fullKey, serialized);
  }

  async delete(key) {
    const client = this._requireClient();
    return client.del(this._formatKey(key));
  }
}

module.exports = {
  CacheProvider,
  InMemoryCacheProvider,
  RedisCacheProvider
};
