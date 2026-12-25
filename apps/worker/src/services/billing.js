const { createLogger } = require('@eos/infra-logger');
const { incrementCounter, trackException } = require('@eos/infra-monitoring');
const { RazorpayClient } = require('./razorpay');

const DELINQUENT_SUBSCRIPTION_STATUSES = new Set(['halted', 'cancelled', 'expired']);

function parseSettings(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return { ...raw };
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

class BillingService {
  constructor(options = {}) {
    this.dbClient = options.dbClient;
    this.razorpay = options.razorpayClient || new RazorpayClient();
    this.logger = options.logger || createLogger({ service: 'eos-worker', component: 'billing' });
    this.batchLimit = options.batchLimit || 100;
  }

  async handleJob(payload = {}, _job = {}, context = {}) {
    const dbClient = context.dbClient || this.dbClient;
    if (!dbClient) {
      throw new Error('[BillingService] dbClient is required for billing.recurring jobs.');
    }

    const action = payload.action || (payload.tenantId ? 'SYNC_TENANT_BILLING' : 'RUN_DUE_BILLING');

    switch (action) {
      case 'INITIALIZE_TENANT_BILLING':
        return this.initializeTenantBilling(dbClient, payload, context);
      case 'SYNC_TENANT_BILLING':
        return this.syncTenantBilling(dbClient, payload, context);
      case 'RUN_DUE_BILLING':
        return this.runDueBilling(dbClient, payload, context);
      default:
        throw new Error(`Unsupported billing.recurring action: ${action}`);
    }
  }

  async _saveBillingSettings(dbClient, tenantId, currentSettings, billingPatch) {
    const updatedSettings = {
      ...currentSettings,
      billing: {
        ...(currentSettings.billing || {}),
        ...billingPatch
      }
    };

    await dbClient.query(
      'UPDATE tenants SET settings_json = $1::jsonb, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL',
      [JSON.stringify(updatedSettings), tenantId]
    );
    return updatedSettings.billing;
  }

  async _findPrimaryContactEmail(dbClient, tenantRow, payload, settings) {
    if (payload.email) return payload.email;
    if (settings.contactEmail) return settings.contactEmail;

    try {
      const { rows } = await dbClient.query(
        `SELECT u.email
         FROM user_tenant_memberships utm
         JOIN users u ON u.id = utm.user_id
         WHERE utm.tenant_id = $1 AND u.deleted_at IS NULL
         ORDER BY utm.joined_at ASC
         LIMIT 1`,
        [tenantRow.id]
      );
      if (rows[0]?.email) return rows[0].email;
    } catch (err) {
      this.logger.warn({ tenantId: tenantRow.id, err: err.message }, 'Could not look up primary tenant contact email');
    }

    return `${tenantRow.slug || tenantRow.id}@billing.educationos.local`;
  }

  async initializeTenantBilling(dbClient, payload, context = {}) {
    const { tenantId } = payload;
    if (!tenantId) throw new Error('[billing.recurring] Missing tenantId for INITIALIZE_TENANT_BILLING.');

    const { rows } = await dbClient.query(
      'SELECT id, name, slug, status, settings_json FROM tenants WHERE id = $1 AND deleted_at IS NULL',
      [tenantId]
    );
    const tenant = rows[0];
    if (!tenant) {
      throw new Error(`[billing.recurring] Tenant ${tenantId} not found.`);
    }

    const settings = parseSettings(tenant.settings_json);
    const existingBilling = settings.billing || {};
    if (existingBilling.provider === 'razorpay' && existingBilling.customerId && !payload.force) {
      this.logger.info({ tenantId, customerId: existingBilling.customerId }, 'Tenant Razorpay billing already initialized');
      return { success: true, skipped: true, tenantId, billing: existingBilling };
    }

    const nowIso = new Date().toISOString();
    if (!this.razorpay.isConfigured()) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('[RazorpayClient FATAL] RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required for billing in production.');
      }
      this.logger.warn({ tenantId }, 'Razorpay credentials missing in non-production; marking tenant billing PENDING_CREDENTIALS');
      const billing = await this._saveBillingSettings(dbClient, tenantId, settings, {
        provider: 'razorpay',
        status: 'PENDING_CREDENTIALS',
        initializedAt: existingBilling.initializedAt || nowIso,
        lastSyncedAt: nowIso
      });
      incrementCounter('eos_billing_jobs_total', { action: 'INITIALIZE_TENANT_BILLING', status: 'pending_credentials' });
      return { success: true, configured: false, tenantId, billing };
    }

    const email = await this._findPrimaryContactEmail(dbClient, tenant, payload, settings);
    const customer = await this.razorpay.createCustomer(
      {
        name: tenant.name,
        email,
        notes: { tenantId: tenant.id, tenantSlug: tenant.slug }
      },
      { signal: context.signal }
    );

    const planId = payload.planId || this.razorpay.defaultPlanId || existingBilling.planId || null;
    let subscription = null;
    if (planId) {
      subscription = await this.razorpay.createSubscription(
        {
          planId,
          customerId: customer.id,
          totalCount: payload.totalCount || 12,
          notes: { tenantId: tenant.id, tenantSlug: tenant.slug }
        },
        { signal: context.signal }
      );
    }

    const billing = await this._saveBillingSettings(dbClient, tenantId, settings, {
      provider: 'razorpay',
      customerId: customer.id,
      ...(subscription ? {
        subscriptionId: subscription.id,
        planId,
        status: subscription.status || 'created',
        shortUrl: subscription.short_url || null,
        paidCount: subscription.paid_count ?? 0,
        remainingCount: subscription.remaining_count ?? null
      } : {
        status: 'CUSTOMER_READY'
      }),
      initializedAt: existingBilling.initializedAt || nowIso,
      lastSyncedAt: nowIso
    });

    incrementCounter('eos_billing_jobs_total', { action: 'INITIALIZE_TENANT_BILLING', status: 'success' });
    this.logger.info({
      tenantId,
      customerId: customer.id,
      subscriptionId: subscription?.id || null,
      status: billing.status
    }, 'Initialized Razorpay billing for tenant');

    return { success: true, configured: true, tenantId, billing };
  }

  async _syncTenantRow(dbClient, tenant, overrideSubscriptionId, context = {}) {
    const settings = parseSettings(tenant.settings_json);
    const existingBilling = settings.billing || {};
    const subscriptionId = overrideSubscriptionId || existingBilling.subscriptionId;

    if (!subscriptionId) {
      throw new Error(`[billing.recurring] Tenant ${tenant.id} has no Razorpay subscriptionId to sync.`);
    }

    const subscription = await this.razorpay.fetchSubscription(subscriptionId, { signal: context.signal });
    let latestInvoice = null;
    try {
      const invoicesRes = await this.razorpay.fetchSubscriptionInvoices(subscriptionId, {
        count: 1,
        signal: context.signal
      });
      latestInvoice = invoicesRes?.items?.[0] || null;
    } catch (invErr) {
      this.logger.warn({ tenantId: tenant.id, subscriptionId, err: invErr.message }, 'Failed to fetch latest Razorpay invoice');
    }

    const nowIso = new Date().toISOString();
    const status = subscription.status || existingBilling.status || 'unknown';
    const isDelinquent = DELINQUENT_SUBSCRIPTION_STATUSES.has(status);

    const billing = await this._saveBillingSettings(dbClient, tenant.id, settings, {
      provider: 'razorpay',
      subscriptionId: subscription.id || subscriptionId,
      planId: subscription.plan_id || existingBilling.planId || null,
      status,
      paidCount: subscription.paid_count ?? existingBilling.paidCount ?? 0,
      remainingCount: subscription.remaining_count ?? existingBilling.remainingCount ?? null,
      currentStart: subscription.current_start || null,
      currentEnd: subscription.current_end || null,
      chargeAt: subscription.charge_at || null,
      ...(latestInvoice ? {
        latestInvoiceId: latestInvoice.id,
        latestInvoiceStatus: latestInvoice.status,
        latestInvoiceAmountDue: latestInvoice.amount_due ?? null
      } : {}),
      delinquentAt: isDelinquent ? (existingBilling.delinquentAt || nowIso) : null,
      lastSyncedAt: nowIso
    });

    incrementCounter('eos_billing_subscriptions_synced_total', { status });
    return { tenantId: tenant.id, subscriptionId, status, billing };
  }

  async syncTenantBilling(dbClient, payload, context = {}) {
    const { tenantId } = payload;
    if (!tenantId) throw new Error('[billing.recurring] Missing tenantId for SYNC_TENANT_BILLING.');

    if (!this.razorpay.isConfigured()) {
      throw new Error('[RazorpayClient FATAL] RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required to sync Razorpay subscriptions.');
    }

    const { rows } = await dbClient.query(
      'SELECT id, name, slug, status, settings_json FROM tenants WHERE id = $1 AND deleted_at IS NULL',
      [tenantId]
    );
    const tenant = rows[0];
    if (!tenant) {
      throw new Error(`[billing.recurring] Tenant ${tenantId} not found.`);
    }

    const result = await this._syncTenantRow(dbClient, tenant, payload.subscriptionId, context);
    incrementCounter('eos_billing_jobs_total', { action: 'SYNC_TENANT_BILLING', status: 'success' });
    this.logger.info({ tenantId, subscriptionId: result.subscriptionId, status: result.status }, 'Synced tenant Razorpay subscription');
    return { success: true, ...result };
  }

  async runDueBilling(dbClient, payload = {}, context = {}) {
    if (!this.razorpay.isConfigured()) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('[RazorpayClient FATAL] RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required for scheduled billing in production.');
      }
      this.logger.warn('Razorpay credentials missing in non-production; skipping scheduled billing sweep');
      incrementCounter('eos_billing_jobs_total', { action: 'RUN_DUE_BILLING', status: 'skipped_unconfigured' });
      return { success: true, configured: false, synced: 0, skipped: true };
    }

    const limit = Number.isInteger(payload.limit) && payload.limit > 0 ? payload.limit : this.batchLimit;
    const { rows } = await dbClient.query(
      `SELECT id, name, slug, status, settings_json
       FROM tenants
       WHERE deleted_at IS NULL
         AND status = 'ACTIVE'
         AND (settings_json->'billing'->>'subscriptionId') IS NOT NULL
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit]
    );

    const results = [];
    const failures = [];

    for (const tenant of rows) {
      if (context.signal?.aborted) {
        throw context.signal.reason instanceof Error ? context.signal.reason : new Error('Billing sweep aborted');
      }
      try {
        const synced = await this._syncTenantRow(dbClient, tenant, null, context);
        results.push(synced);
      } catch (err) {
        failures.push({ tenantId: tenant.id, error: err.message });
        incrementCounter('eos_billing_sync_errors_total', { tenantId: tenant.id });
        trackException(err, { component: 'billing', tenantId: tenant.id });
      }
    }

    if (failures.length > 0) {
      incrementCounter('eos_billing_jobs_total', { action: 'RUN_DUE_BILLING', status: 'failed' });
      throw new Error(`Scheduled Razorpay billing sweep failed for ${failures.length} tenant(s): ${failures.map((f) => f.tenantId).join(', ')}`);
    }

    incrementCounter('eos_billing_jobs_total', { action: 'RUN_DUE_BILLING', status: 'success' });
    this.logger.info({ syncedCount: results.length, scheduledDate: payload.scheduledDate || null }, 'Completed scheduled Razorpay billing sweep');
    return { success: true, configured: true, synced: results.length, results };
  }
}

module.exports = { BillingService, DELINQUENT_SUBSCRIPTION_STATUSES };
