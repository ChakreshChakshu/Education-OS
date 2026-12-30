const { MailProvider } = require('./MailProvider');

class ResendMailProvider extends MailProvider {
  constructor(options = {}) {
    super();
    this.explicitApiKey = options.apiKey !== undefined;
    this.apiKey = options.apiKey !== undefined ? options.apiKey : (process.env.RESEND_API_KEY || null);
    this.fromEmail = options.fromEmail || null;
    this.baseUrl = options.baseUrl || 'https://api.resend.com';
    this.fetchFn = options.fetchFn || fetch;
    this.timeoutMs = options.timeoutMs || 15_000;
    this.allowMock = options.allowMock === true;
  }

  async sendMail({ to, subject, html, text, from, idempotencyKey, signal }) {
    if (!to || !subject) {
      throw new Error('Recipient (to) and subject are required to send an email.');
    }

    const recipient = Array.isArray(to) ? to : [to];
    const apiKey = this.explicitApiKey ? this.apiKey : (this.apiKey || process.env.RESEND_API_KEY || null);
    const fromSender = from || this.fromEmail || process.env.RESEND_FROM_EMAIL || 'EducationOS <onboarding@resend.dev>';

    if (!apiKey) {
      if (process.env.NODE_ENV === 'production' && !this.allowMock) {
        throw new Error('[ResendMailProvider FATAL] RESEND_API_KEY is required in production.');
      }
      console.warn('[ResendMailProvider] RESEND_API_KEY is not configured; email logged in local mock mode.');
      return {
        id: `mock_${Date.now()}`,
        success: true,
        mock: true,
        to: recipient,
        subject
      };
    }

    const payload = {
      from: fromSender,
      to: recipient,
      subject,
      html: html || (text ? `<p>${text}</p>` : '<p></p>')
    };

    if (text) {
      payload.text = text;
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort(signal.reason || new Error('Email request aborted'));
    signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(new Error(`Resend API timed out after ${this.timeoutMs}ms`)), this.timeoutMs);

    try {
      const response = await this.fetchFn(`${this.baseUrl}/emails`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey })
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errorMsg = data?.message || data?.error?.message || `Resend API returned HTTP ${response.status}`;
        throw new Error(`[ResendMailProvider] Failed to send email: ${errorMsg}`);
      }

      return {
        id: data.id,
        success: true,
        data
      };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

module.exports = { ResendMailProvider };
