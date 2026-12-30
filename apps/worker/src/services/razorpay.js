const { createLogger } = require('@eos/infra-logger');

class RazorpayClient {
  constructor(options = {}) {
    this.keyId = options.keyId ?? process.env.RAZORPAY_KEY_ID ?? '';
    this.keySecret = options.keySecret ?? process.env.RAZORPAY_KEY_SECRET ?? '';
    this.baseUrl = String(
      options.baseUrl || process.env.RAZORPAY_API_BASE_URL || 'https://api.razorpay.com/v1'
    ).replace(/\/+$/, '');
    this.defaultPlanId = options.defaultPlanId ?? process.env.RAZORPAY_DEFAULT_PLAN_ID ?? '';
    this.timeoutMs = options.timeoutMs || 15_000;
    this.fetchFn = options.fetchFn || fetch;
    this.logger = options.logger || createLogger({ service: 'eos-worker', component: 'razorpay' });
  }

  isConfigured() {
    return Boolean(this.keyId && this.keySecret);
  }

  _requireConfigured() {
    if (!this.isConfigured()) {
      throw new Error('[RazorpayClient FATAL] RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required.');
    }
  }

  async _request(method, endpoint, body, { signal } = {}) {
    this._requireConfigured();
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('Razorpay request aborted');
    }

    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort(signal.reason);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`Razorpay API timed out after ${this.timeoutMs}ms`));
    }, this.timeoutMs);

    try {
      const auth = Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64');
      const headers = {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json'
      };
      const init = {
        method,
        headers,
        signal: controller.signal
      };

      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }

      const response = await this.fetchFn(`${this.baseUrl}${endpoint}`, init);
      const rawText = await response.text();
      let parsed = {};
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { raw: rawText };
        }
      }

      if (!response.ok) {
        const description = parsed?.error?.description || parsed?.message || response.statusText || 'Unknown Razorpay error';
        const err = new Error(`Razorpay API ${method} ${endpoint} failed (${response.status}): ${description}`);
        err.statusCode = response.status;
        err.razorpayCode = parsed?.error?.code;
        throw err;
      }

      return parsed;
    } catch (err) {
      if (timedOut) {
        throw new Error(`Razorpay API ${method} ${endpoint} timed out after ${this.timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async createCustomer({ name, email, contact, notes = {} }, options = {}) {
    const payload = {
      name: String(name || 'Tenant').slice(0, 50),
      email,
      fail_existing: '0',
      notes
    };
    if (contact) payload.contact = contact;
    return this._request('POST', '/customers', payload, options);
  }

  async createSubscription({ planId, customerId, totalCount = 12, customerNotify = 1, notes = {} }, options = {}) {
    if (!planId) throw new Error('Razorpay planId is required to create a subscription.');
    if (!customerId) throw new Error('Razorpay customerId is required to create a subscription.');
    return this._request('POST', '/subscriptions', {
      plan_id: planId,
      customer_id: customerId,
      total_count: totalCount,
      customer_notify: customerNotify,
      notes
    }, options);
  }

  async fetchSubscription(subscriptionId, options = {}) {
    if (!subscriptionId) throw new Error('Razorpay subscriptionId is required.');
    return this._request('GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`, undefined, options);
  }

  async fetchSubscriptionInvoices(subscriptionId, { count = 5, signal } = {}) {
    if (!subscriptionId) throw new Error('Razorpay subscriptionId is required.');
    return this._request(
      'GET',
      `/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=${Number(count) || 5}`,
      undefined,
      { signal }
    );
  }
}

module.exports = { RazorpayClient };
