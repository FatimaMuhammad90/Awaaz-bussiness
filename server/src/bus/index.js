import crypto from 'node:crypto';
import { Kafka, logLevel } from 'kafkajs';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { getContext, runWithContext } from '../lib/context.js';

export const TOPICS = {
  received: 'voice.command.received',
  interpreted: 'command.interpreted',
  confirmed: 'command.confirmed',
  invoice: 'invoice.created',
  payment: 'payment.recorded',
  domain: 'business.events',
  notification: 'notification.created',
  dead: 'dead-letter',
};

const RETRIES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function envelope(type, tenantId, data, eventId = crypto.randomUUID()) {
  return { eventId, type, tenantId: String(tenantId), requestId: getContext().requestId || eventId, data };
}

/** Retry, then park the message on the dead-letter topic. */
async function handleWithRetry(bus, group, topic, event, handler, delayMs) {
  await runWithContext({ tenantId: event.tenantId, requestId: event.requestId }, async () => {
    for (let attempt = 1; attempt <= RETRIES; attempt++) {
      try { await handler(event, topic); return; } catch (err) {
        logger.warn({ group, topic, attempt, err: err.message }, 'event handler failed');
        if (attempt < RETRIES) await sleep(delayMs * attempt);
        else {
          await bus.publish(TOPICS.dead, { ...event, failedTopic: topic, failedGroup: group, error: err.message });
          await handler.onDead?.(event, err);
        }
      }
    }
  });
}

/** In-process bus for tests and quick development without Kafka. */
export class MemoryBus {
  subs = [];
  log = [];
  pending = new Set();
  down = false;
  async publish(topic, event) {
    if (this.down) throw new Error('Kafka unavailable');
    const copy = structuredClone(event);
    this.log.push({ topic, event: copy });
    for (const s of this.subs) {
      if (!s.topics.includes(topic)) continue;
      // setImmediate keeps delivery asynchronous, like a real broker.
      const p = new Promise((resolve) => setImmediate(resolve))
        .then(() => handleWithRetry(this, s.group, topic, structuredClone(copy), s.handler, 5))
        .catch((err) => logger.error({ err: err.message }, 'memory bus delivery failed'))
        .finally(() => this.pending.delete(p));
      this.pending.add(p);
    }
  }
  async subscribe(group, topics, handler) { this.subs.push({ group, topics, handler }); }
  async idle() { while (this.pending.size) await Promise.all([...this.pending]); }
  async stop() { await this.idle(); }
}

export class KafkaBus {
  constructor(brokers = config.kafkaBrokers) {
    this.kafka = new Kafka({
      clientId: 'awaaz', brokers, logLevel: logLevel.NOTHING,
      connectionTimeout: 3000, requestTimeout: 10000, retry: { retries: 2, initialRetryTime: 300 },
    });
    this.producer = this.kafka.producer({ allowAutoTopicCreation: false });
    this.consumers = [];
    this.connected = null;
    this.topicsReady = null;
    this.stopped = false;
  }
  ensureTopics() {
    this.topicsReady ||= (async () => {
      const admin = this.kafka.admin();
      try {
        await admin.connect();
        const existing = new Set(await admin.listTopics());
        const topics = Object.values(TOPICS).filter((t) => !existing.has(t)).map((topic) => ({ topic, numPartitions: 3 }));
        if (topics.length) await admin.createTopics({ topics, waitForLeaders: true });
      } finally { await admin.disconnect(); }
    })().catch((err) => { this.topicsReady = null; throw err; });
    return this.topicsReady;
  }
  async publish(topic, event) {
    try {
      await this.ensureTopics();
      this.connected ||= this.producer.connect();
      await this.connected;
      // Tenant id is the key, so one tenant's events stay ordered.
      await this.producer.send({ topic, messages: [{ key: event.tenantId, value: JSON.stringify(event) }] });
    } catch (err) {
      this.connected = null;
      throw new Error(`Kafka unavailable: ${err.message}`);
    }
  }
  /** Keeps trying in the background so the API can start while Kafka is down. */
  async subscribe(group, topics, handler) {
    const start = async () => {
      while (!this.stopped) {
        const consumer = this.kafka.consumer({
          groupId: `awaaz-${group}`, sessionTimeout: 30000,
          retry: { retries: 5, restartOnFailure: async () => true },
        });
        try {
          await this.ensureTopics();
          await consumer.connect();
          await consumer.subscribe({ topics, fromBeginning: true });
          await consumer.run({
            eachMessage: async ({ topic, message, heartbeat }) => {
              let event;
              try { event = JSON.parse(message.value.toString()); } catch { return; }
              // Speech models can be slow on CPU: keep the group membership alive meanwhile.
              const beat = setInterval(() => heartbeat().catch(() => {}), 3000);
              try { await handleWithRetry(this, group, topic, event, handler, 500); } finally { clearInterval(beat); }
            },
          });
          this.consumers.push(consumer);
          logger.info({ group }, 'consumer running');
          return;
        } catch (err) {
          logger.warn({ group, err: err.message }, 'Kafka not ready, retrying');
          await consumer.disconnect().catch(() => {});
          await sleep(5000);
        }
      }
    };
    start();
  }
  async stop() {
    this.stopped = true;
    await Promise.all(this.consumers.map((c) => c.disconnect()));
    await this.producer.disconnect().catch(() => {});
  }
}

export const createBus = () => (config.bus === 'memory' ? new MemoryBus() : new KafkaBus());
