const { PROCESSORS } = require('../processors');

class WorkerPool {
  constructor(queueProvider, options = {}) {
    this.queue = queueProvider;
    this.queues = options.queues || ['default', 'video', 'email', 'billing'];
    this.concurrency = options.concurrency || 3;
    this.pollIntervalMs = options.pollIntervalMs || 1000;
    this.leaseSeconds = 120;
    this.recoveryIntervalMs = 30_000;
    this.defaultTimeoutMs = options.defaultTimeoutMs || 120_000;
    this.queueTimeoutsMs = {
      video: 30 * 60 * 1000,
      ...(options.queueTimeoutsMs || {})
    };
    this.active = false;
    this.inFlightJobs = new Set();
    this.processedIdempotencyKeys = new Set(); // In-memory fast-path cache backed by DB idempotency
  }

  getTimeoutMs(job) {
    if (Number.isFinite(job.timeoutMs) && job.timeoutMs > 0) return job.timeoutMs;
    return this.queueTimeoutsMs[job.queueName] || this.defaultTimeoutMs;
  }

  start() {
    this.active = true;
    console.log(`[WorkerPool] Worker pool started across queues [${this.queues.join(', ')}] with concurrency=${this.concurrency}`);
    this.poll();
  }

  async stop() {
    this.active = false;
    console.log('[WorkerPool] Stopping worker pool... waiting for in-flight jobs to complete');
    const start = Date.now();
    while (this.inFlightJobs.size > 0 && (Date.now() - start) < 5000) {
      await new Promise(r => setTimeout(r, 200));
    }
    console.log('[WorkerPool] Worker pool cleanly stopped');
  }

  async poll() {
    let recoverAt = 0;
    while (this.active) {
      if (Date.now() >= recoverAt) {
        recoverAt = Date.now() + this.recoveryIntervalMs;
        try {
          const recovered = await this.queue.reapStalled(this.leaseSeconds);
          if (recovered) console.warn(`[WorkerPool] Recovered ${recovered} expired leases`);
        } catch (error) {
          console.error('[WorkerPool] Could not recover stalled jobs:', error.message);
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
              // Run job without blocking polling loop
              this.executeJob(job).catch((error) => {
                console.error('[WorkerPool] Could not finish a job:', error.message);
              }).finally(() => {
                this.inFlightJobs.delete(execution);
              });
            }
          }
        } catch (err) {
          console.error(`[WorkerPool] Error polling queue ${queueName}:`, err.message);
        }
      }

      // If no jobs were found on any queue, back off slightly before polling again
      if (!foundJob) {
        await new Promise(r => setTimeout(r, this.pollIntervalMs));
      }
    }
  }

  async executeJob(job) {
    const { id, jobName, payload, attempts, maxAttempts } = job;
    console.log(`[WorkerPool] Executing job '${jobName}' (${id}) - Attempt ${attempts}/${maxAttempts}`);

    // DB-backed + in-memory idempotency check: guard against duplicate task executions
    const idempotencyKey = payload && (payload.idempotencyKey || payload._idempotencyKey);
    if (idempotencyKey) {
      const alreadyProcessed = this.processedIdempotencyKeys.has(idempotencyKey) ||
        (typeof this.queue.hasCompletedIdempotencyKey === 'function' &&
          await this.queue.hasCompletedIdempotencyKey(idempotencyKey));
      if (alreadyProcessed) {
        console.warn(`[WorkerPool] Idempotent skip: Key '${idempotencyKey}' already processed. Acknowledging duplicate job ${id}.`);
        this.processedIdempotencyKeys.add(idempotencyKey);
        await this.queue.ack(id, attempts);
        return;
      }
    }

    const processor = PROCESSORS[jobName];
    if (!processor) {
      const errMsg = `No processor registered for job '${jobName}'`;
      console.error(`[WorkerPool] ${errMsg}`);
      await this.queue.moveToDeadLetter(id, errMsg, attempts);
      return;
    }

    const controller = new AbortController();
    const timeoutMs = this.getTimeoutMs(job);
    let timedOut = false;
    let timeoutTimer;
    const heartbeat = setInterval(() => {
      if (timedOut) return;
      this.queue.renewLease(id, attempts, this.leaseSeconds).then((renewed) => {
        if (!renewed) clearInterval(heartbeat);
      }).catch((err) => console.error('[WorkerPool] Could not renew job lease:', err.message));
    }, this.recoveryIntervalMs);
    heartbeat.unref();

    try {
      const executionPromise = Promise.resolve().then(() =>
        processor(payload, job, { signal: controller.signal })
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

      console.log(`[WorkerPool] Completed job '${jobName}' (${id}) successfully`);
    } catch (err) {
      console.error(`[WorkerPool] Failed job '${jobName}' (${id}):`, err.message);
      const retryResult = await this.queue.retry(id, err, null, attempts);
      if (!retryResult) return;
      if (retryResult.status === 'DEAD_LETTER') {
        console.error(`[WorkerPool] 💀 Job '${jobName}' (${id}) EXHAUSTED max attempts (${maxAttempts}) -> Moved to DEAD_LETTER queue`);
      } else {
        console.warn(`[WorkerPool] Scheduled retry for job '${jobName}' (${id}) after backoff delay`);
      }
    } finally {
      clearTimeout(timeoutTimer);
      clearInterval(heartbeat);
    }
  }
}

module.exports = { WorkerPool };
