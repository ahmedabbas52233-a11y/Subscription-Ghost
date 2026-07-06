import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

/**
 * ioredis's default retry strategy retries every 50–2000ms *forever* and
 * fires an 'error' event on every single failed attempt. With no Redis
 * running locally, that prints a fresh "Redis error" line several times a
 * second, indefinitely. This backs off much more gently and caps the delay,
 * so a missing Redis is still clearly reported but doesn't flood the log.
 */
const retryStrategy = (times: number): number => Math.min(times * 500, 10_000);

let loggedConnectionError = false;

/* ── Shared Redis connection (used by plain app code, e.g. caching) ─ */
export const redisConnection = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,   // required by BullMQ
  retryStrategy,
});

redisConnection.on('connect', () => {
  loggedConnectionError = false;
  console.log('✅ Redis connected');
});

redisConnection.on('error', (err) => {
  // Only print the first failure in a row, not every retry attempt.
  if (loggedConnectionError) return;
  loggedConnectionError = true;
  console.error(`❌ Redis error: ${err.message} (will keep retrying quietly in the background)`);
  console.error('   → Is Redis running? Try: docker compose up -d  (from the project root)');
});

/* ── BullMQ connection options ───────────────────────────────────
   BullMQ bundles its own copy of ioredis. Passing a live ioredis
   *instance* created from a different ioredis install can fail to
   type-check (and sometimes misbehave) if versions drift, so we
   hand BullMQ a plain connection config instead and let it manage
   its own client internally. */
const bullmqConnection = { url: REDIS_URL, retryStrategy };

/* ── Alert Queue ─────────────────────────────────────────────── */
export const alertQueue = new Queue('alert-queue', {
  connection: bullmqConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

let loggedQueueError = false;
alertQueue.on('error', (err) => {
  if (loggedQueueError) return;
  loggedQueueError = true;
  console.error(`❌ Alert queue Redis error: ${err.message} (will keep retrying quietly in the background)`);
});

// Note: BullMQ v5 no longer needs a separate QueueScheduler — delayed/
// recurring job promotion is handled internally by the Worker.

export { Queue, Worker, bullmqConnection };
