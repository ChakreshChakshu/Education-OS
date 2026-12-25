const { createLogger } = require('@eos/infra-logger');
const { incrementCounter, trackException } = require('@eos/infra-monitoring');
const { JOBS } = require('../jobs');

function getUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function startScheduler(queueProvider, options = {}) {
  const logger = options.logger || createLogger({ service: 'eos-worker', component: 'scheduler' });
  const intervalMs = options.intervalMs || 24 * 60 * 60 * 1000;
  let stopped = false;
  let running = false;

  const enqueueDailyBilling = async () => {
    if (stopped || running) return null;
    if (!queueProvider || typeof queueProvider.enqueue !== 'function') {
      logger.warn('Scheduler skipped billing enqueue: queueProvider missing');
      return null;
    }

    running = true;
    try {
      const scheduledDate = getUtcDateKey(options.now ? options.now() : new Date());
      const idempotencyKey = `scheduler:billing.recurring:${scheduledDate}`;
      const job = await queueProvider.enqueue(
        JOBS.BILLING_RECURRING,
        {
          action: 'RUN_DUE_BILLING',
          scheduledDate,
          idempotencyKey
        },
        {
          queueName: 'billing',
          idempotencyKey
        }
      );
      incrementCounter('eos_scheduler_runs_total', { jobName: JOBS.BILLING_RECURRING, status: 'enqueued' });
      logger.info({ scheduledDate, jobId: job?.id || null, idempotencyKey }, 'Scheduled recurring billing sweep');
      return job;
    } catch (err) {
      incrementCounter('eos_scheduler_runs_total', { jobName: JOBS.BILLING_RECURRING, status: 'error' });
      trackException(err, { component: 'scheduler', jobName: JOBS.BILLING_RECURRING });
      return null;
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    enqueueDailyBilling().catch((err) => {
      trackException(err, { component: 'scheduler' });
    });
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  logger.info({ intervalMs }, 'Scheduler service initialized');

  if (options.runOnStart) {
    enqueueDailyBilling().catch((err) => {
      trackException(err, { component: 'scheduler' });
    });
  }

  return {
    runNow: enqueueDailyBilling,
    isActive: () => !stopped,
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      logger.info('Scheduler service stopped');
    }
  };
}

module.exports = { startScheduler, getUtcDateKey };
