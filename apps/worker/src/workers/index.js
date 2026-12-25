const { createLogger } = require('@eos/infra-logger');
const { incrementCounter, observeHistogram, setGauge, trackException } = require('@eos/infra-monitoring');
const { PROCESSORS } = require('../processors');

class WorkerPool {
  constructor(queueProvider, options = {}) {
    this.queue = queueProvider;
    this.dbClient = options.dbClient || null;
    this.queues = options.queues || ['default', 'video', 'email', 'billing'];
    this.concurrency = options.concurrency || 3;
    this.pollIntervalMs = options.pollIntervalMs || 1000;
    this.drainTimeoutMs = options.drainTimeoutMs || 15_000;
    this.leaseSeconds = 120;
    this.recoveryIntervalMs = 30_000;
    this.defaultTimeoutMs = options.defaultTimeoutMs || 120_000;
    this.queueTimeoutsMs = {
      video: 30 * 60 * 1000,
      ...(options.queueTimeoutsMs || {})
    };
    this.active = false;
    this.inFlightJobs = new Set();
    this.activeControllers = new Set();
    this.processedIdempotencyKeys = new Set(); // In-memory fast-path cache backed by DB idempotency
    this.logger = options.logger || createLogger({ service: 'eos-worker', component: 'worker-pool' });
  }

  getTimeoutMs(job) {
    if (Number.isFinite(job.timeoutMs) && job.timeoutMs > 0) return job.timeoutMs;
    return this.queueTimeoutsMs[job.queueName] || this.defaultTimeoutMs;
  }

  start() {
    this.active = true;
    this.logger.info({ queues: this.queues, concurrency: this.concurrency }, 'Worker pool started');
    this.poll();
  }

  async stop() {
    this.active = false;
    this.logger.info({ inFlightCount: this.inFlightJobs.size }, 'Stopping worker pool; waiting for in-flight jobs to drain');
    const start = Date.now();
    while (this.inFlightJobs.size > 0 && (Date.now() - start) < this.drainTimeoutMs) {
      await new Promise(r => setTimeout(r, 200));
    }
    if (this.inFlightJobs.size > 0) {
      this.logger.warn({ inFlightCount: this.inFlightJobs.size }, 'Aborting remaining in-flight job(s) on shutdown');
      const shutdownErr = new Error('Worker shutting down');
      for (const controller of this.activeControllers) {
        controller.abort(shutdownErr);
      }
      const abortWaitStart = Date.now();
      while (this.inFlightJobs.size > 0 && (Date.now() - abortWaitStart) < 5000) {
        await new Promise(r => setTimeout(r, 100));
      }
    }
    this.logger.info('Worker pool cleanly stopped');
  }

  async poll() {
    let recoverAt = 0;
    while (this.active) {
      if (Date.now() >= recoverAt) {
        recoverAt = Date.now() + this.recoveryIntervalMs;
        try {
          const recovered = await this.queue.reapStalled(this.leaseSeconds);
          if (recovered) {
            incrementCounter('eos_worker_stalled_reaped_total', {}, recovered);
            this.logger.warn({ recovered }, 'Recovered expired job leases');
          }
        } catch (error) {
          trackException(error, { component: 'worker-pool', action: 'reapStalled' });
        }
      }
      let foundJob = false;

      for (const queueName of this.queues) {
        if (!this.active) break;
        if (this.inFlightJobs.size >= this.concurrency) {
          await new Promise(r => setTimeout(r, 100));
          break;
        }

        try {
          const availableSlots = this.concurrency - this.inFlightJobs.size;
          if (availableSlots <= 0) break;

          const jobs = await this.queue.dequeue(queueName, availableSlots, this.leaseSeconds);
          if (jobs && jobs.length > 0) {
            foundJob = true;
            for (const job of jobs) {
              const execution = `${job.id}:${job.attempts}`;
              this.inFlightJobs.add(execution);
              setGauge('eos_worker_in_flight_jobs', {}, this.inFlightJobs.size);
              // Run job without blocking polling loop
              this.executeJob(job).catch((error) => {
                trackException(error, { component: 'worker-pool', jobId: job.id, jobName: job.jobName });
              }).finally(() => {
                this.inFlightJobs.delete(execution);
                setGauge('eos_worker_in_flight_jobs', {}, this.inFlightJobs.size);
              });
            }
          }
        } catch (err) {
          trackException(err, { component: 'worker-pool', queueName, action: 'poll' });
        }
      }

      // If no jobs were found on any queue, back off slightly before polling again
      if (!foundJob) {
        await new Promise(r => setTimeout(r, this.pollIntervalMs));
      }
    }
  }

  async executeJob(job) {
    const { id, jobName, queueName, payload, attempts, maxAttempts } = job;
    const startedAtMs = Date.now();
    this.logger.info({ jobId: id, jobName, queueName, attempts, maxAttempts }, 'Executing job');

    // DB-backed + in-memory idempotency check: guard against duplicate task executions
    const idempotencyKey = payload && (payload.idempotencyKey || payload._idempotencyKey);
    if (idempotencyKey) {
      const alreadyProcessed = this.processedIdempotencyKeys.has(idempotencyKey) ||
        (typeof this.queue.hasCompletedIdempotencyKey === 'function' &&
          await this.queue.hasCompletedIdempotencyKey(idempotencyKey));
      if (alreadyProcessed) {
        this.logger.warn({ jobId: id, jobName, idempotencyKey }, 'Idempotent skip for already-processed key');
        incrementCounter('eos_worker_jobs_total', { jobName, queueName: queueName || 'default', status: 'skipped_idempotent' });
        this.processedIdempotencyKeys.add(idempotencyKey);
        await this.queue.ack(id, attempts);
        return;
      }
    }

    const processor = PROCESSORS[jobName];
    if (!processor) {
      const errMsg = `No processor registered for job '${jobName}'`;
      this.logger.error({ jobId: id, jobName }, errMsg);
      incrementCounter('eos_worker_jobs_total', { jobName, queueName: queueName || 'default', status: 'dead_letter' });
      await this.queue.moveToDeadLetter(id, errMsg, attempts);
      return;
    }

    const controller = new AbortController();
    this.activeControllers.add(controller);
    const timeoutMs = this.getTimeoutMs(job);
    let timedOut = false;
    let timeoutTimer;
    const heartbeat = setInterval(() => {
      if (timedOut) return;
      this.queue.renewLease(id, attempts, this.leaseSeconds).then((renewed) => {
        if (!renewed) clearInterval(heartbeat);
      }).catch((err) => {
        this.logger.warn({ jobId: id, jobName, err: err.message }, 'Could not renew job lease');
      });
    }, this.recoveryIntervalMs);
    heartbeat.unref();

    try {
      const executionPromise = Promise.resolve().then(() =>
        processor(payload, job, { signal: controller.signal, dbClient: this.dbClient })
      );
      const timeoutPromise = new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => {
          timedOut = true;
          clearInterval(heartbeat);
          const timeoutErr = new Error(`Job '${jobName}' (${id}) timed out after ${timeoutMs}ms`);
          controller.abort(timeoutErr);
          reject(timeoutErr);
        }, timeoutMs);
      });

      await Promise.race([executionPromise, timeoutPromise]);
      if (!(await this.queue.ack(id, attempts))) return;

      if (idempotencyKey) {
        this.processedIdempotencyKeys.add(idempotencyKey);
        // Keep set bounded
        if (this.processedIdempotencyKeys.size > 5000) {
          const first = this.processedIdempotencyKeys.values().next().value;
          this.processedIdempotencyKeys.delete(first);
        }
      }

      const durationSec = (Date.now() - startedAtMs) / 1000;
      incrementCounter('eos_worker_jobs_total', { jobName, queueName: queueName || 'default', status: 'completed' });
      observeHistogram('eos_worker_job_duration_seconds', { jobName, queueName: queueName || 'default' }, durationSec);
      this.logger.info({ jobId: id, jobName, durationSec }, 'Job completed successfully');
    } catch (err) {
      const durationSec = (Date.now() - startedAtMs) / 1000;
      observeHistogram('eos_worker_job_duration_seconds', { jobName, queueName: queueName || 'default' }, durationSec);
      trackException(err, { component: 'worker-pool', jobId: id, jobName, queueName: queueName || 'default' });

      const retryResult = await this.queue.retry(id, err, null, attempts);
      if (!retryResult) return;
      if (retryResult.status === 'DEAD_LETTER') {
        incrementCounter('eos_worker_jobs_total', { jobName, queueName: queueName || 'default', status: 'dead_letter' });
        this.logger.error({ jobId: id, jobName, maxAttempts }, 'Job exhausted max attempts and moved to DEAD_LETTER');
      } else {
        incrementCounter('eos_worker_jobs_total', { jobName, queueName: queueName || 'default', status: 'retried' });
        this.logger.warn({ jobId: id, jobName, attempts }, 'Scheduled job retry after backoff delay');
      }
    } finally {
      this.activeControllers.delete(controller);
      clearTimeout(timeoutTimer);
      clearInterval(heartbeat);
    }
  }
}

module.exports = { WorkerPool };
