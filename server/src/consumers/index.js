import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import { TOPICS, envelope } from '../bus/index.js';
import { Command, Customer, Notification, AuditEvent, ProcessedEvent } from '../db/models.js';
import { catalogue, nameKey, ActionError } from '../actions/catalogue.js';
import { interpret } from '../nlu/ai.js';
import { validateInterpretation } from '../nlu/validate.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function findCustomers(name, session) {
  const key = nameKey(name);
  const exact = await Customer.find({ nameKey: key }).session(session || null).lean();
  if (exact.length) return exact;
  // "ahmed" also matches "ahmed khan" (whole words only).
  const part = await Customer.find({ nameKey: new RegExp(`(^| )${escapeRe(key)}( |$)`) }).session(session || null).lean();
  if (part.length) return part;
  // Names come from speech, so one name can arrive spelled two ways (Ahmad / Ahmed, Mohammad / Muhammed).
  const all = await Customer.find().limit(1000).session(session || null).lean();
  return all.filter((c) => spelling(c.nameKey) === spelling(key));
}

/** Ignores the usual differences in writing Urdu names in English: e/i/a, o/u and doubled letters. */
export const spelling = (s) => String(s).replace(/[ei]/g, 'a').replace(/o/g, 'u').replace(/([b-df-hj-np-tv-z])\1+/g, '$1');

/** Attach customer ids, or ask the owner to choose / add. */
export async function resolveCustomers(actions) {
  const adding = new Set(actions.filter((a) => a.intent === 'create_customer').map((a) => nameKey(a.params.name)));
  let needsChoice = false;
  const out = [];
  for (const a of actions) {
    const def = catalogue[a.intent];
    const item = { ...a, icon: def.icon, kind: def.kind, summary: def.summary(a.params) };
    if (def.customer && !adding.has(nameKey(a.params.customer))) {
      const found = await findCustomers(a.params.customer);
      if (found.length === 1) {
        item.customerId = String(found[0]._id);
        // The owner confirms the saved name, not the spelling that was heard.
        item.params = { ...a.params, customer: found[0].name };
        item.summary = def.summary(item.params);
      } else {
        needsChoice = true;
        item.choices = found.map((c) => ({ id: String(c._id), name: c.name, last4: c.phone?.slice(-4) || '' }));
      }
    }
    out.push(item);
  }
  return { actions: out, needsChoice };
}

export async function runAction(action, session) {
  const def = catalogue[action.intent];
  const params = def.schema.parse(action.params); // validate again right before running
  let customer;
  if (def.customer) {
    if (action.customerId) customer = await Customer.findById(action.customerId).session(session || null);
    else {
      const found = await findCustomers(params.customer, session);
      if (found.length === 1) [customer] = found;
    }
    if (!customer) throw new ActionError(`Customer "${params.customer}" not found`);
  }
  return def.run(params, { session: session || null, customer });
}

/* ---- pipeline consumer: audio/text -> validated actions ---- */
export function pipelineHandler(bus) {
  const handler = async (event) => {
    const { commandId, audioPath, text } = event.data;
    const cmd = await Command.findOneAndUpdate({ _id: commandId, status: { $in: ['listening', 'understanding'] } },
      { status: 'understanding' }, { new: true });
    if (!cmd) return; // already processed (idempotent)
    await bus.publish(TOPICS.interpreted, envelope('command.status', event.tenantId, { commandId, status: 'understanding' }));

    const parent = cmd.parentId ? await Command.findById(cmd.parentId).lean() : null;
    const previous = (parent?.actions || []).map(({ intent, params }) => ({ intent, params }));
    const ai = await interpret({ audioPath, lang: cmd.lang, text, previousActions: previous });

    let result;
    if (!ai.clear) result = { status: 'unclear', actions: [], message: 'I could not hear clearly. Please say it again.', messageCode: 'unclear', missing: [] };
    else result = validateInterpretation(ai.interpretation);

    if (result.status === 'ready') {
      const resolved = await resolveCustomers(result.actions);
      result.actions = resolved.actions;
      if (resolved.needsChoice) result.status = 'needs_choice';
      else if (resolved.actions.every((a) => a.kind === 'query')) {
        // Read-only questions change nothing, but the owner still confirms (see Task 2.2).
        result.status = 'ready';
      }
    }
    Object.assign(cmd, {
      status: result.status, actions: result.actions, message: result.message,
      messageCode: result.messageCode, missing: result.missing,
      transcript: ai.transcript, english: ai.english,
      expiresAt: new Date(Date.now() + config.confirmTtlMs),
    });
    await cmd.save();
    // A correction or added detail replaces the earlier command so it cannot also be confirmed.
    if (parent && ['ready', 'needs_choice', 'needs_info'].includes(result.status)) {
      await Command.updateOne({ _id: parent._id, status: { $in: ['ready', 'needs_choice', 'needs_info'] } }, { status: 'superseded' });
    }
    if (result.status === 'unsupported') logger.info({ commandId }, 'unsupported request');
    if (audioPath) await fs.rm(audioPath, { force: true }); // retention: delete raw audio once processed
    await bus.publish(TOPICS.interpreted, envelope('command.interpreted', event.tenantId, { commandId, status: cmd.status }));
  };
  handler.onDead = async (event) => {
    const { commandId, audioPath } = event.data;
    await Command.updateOne({ _id: commandId }, { status: 'failed', message: 'Voice service is not available. Try again.', messageCode: 'unavailable' });
    if (audioPath) await fs.rm(audioPath, { force: true });
    await bus.publish(TOPICS.interpreted, envelope('command.status', event.tenantId, { commandId, status: 'failed' }));
  };
  return handler;
}

/* ---- executor consumer: runs confirmed actions in ONE transaction ---- */
const topicFor = (type) => ({ 'invoice.created': TOPICS.invoice, 'payment.recorded': TOPICS.payment }[type] || TOPICS.domain);

export function executorHandler(bus) {
  return async (event) => {
    const { commandId } = event.data;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const key = `executor:${event.eventId}`;
        if (await ProcessedEvent.exists({ key }).session(session)) return;
        const cmd = await Command.findOne({ _id: commandId, status: 'confirmed' }).session(session);
        if (!cmd) return;
        const results = [];
        const outbox = [];
        const data = [];
        for (const [i, action] of cmd.actions.entries()) {
          const r = await runAction(action, session);
          results.push(r.text);
          data.push({ code: action.intent, vals: r.vals });
          for (const [j, e] of (r.events || []).entries()) {
            outbox.push({ ...e, eventId: `${commandId}-${i}-${j}` });
          }
        }
        Object.assign(cmd, { status: 'done', results, data, outbox });
        await cmd.save({ session });
        await ProcessedEvent.create([{ key }], { session });
      });
    } catch (err) {
      if (!(err instanceof ActionError)) throw err; // infrastructure error: retry / dead-letter
      await Command.updateOne({ _id: commandId, status: 'confirmed' }, { status: 'failed', message: err.message, messageCode: err.code, data: [{ code: err.code, vals: err.vals }] });
    } finally {
      await session.endSession();
    }
    // Outbox: if publishing fails, the retry republishes with the same event ids.
    const cmd = await Command.findById(commandId).lean();
    for (const e of cmd?.outbox || []) {
      await bus.publish(topicFor(e.type), envelope(e.type, event.tenantId, { ...e.data, customerId: e.customerId, commandId }, e.eventId));
    }
    await bus.publish(TOPICS.domain, envelope('command.status', event.tenantId, { commandId, status: cmd?.status }));
  };
}

/* ---- notification consumer: customer messages (simulated delivery) ---- */
export function notificationHandler(bus) {
  return async (event) => {
    const { customerId, commandId, ...data } = event.data;
    if (!customerId || event.type === 'command.status') return;
    await Notification.updateOne({ eventId: event.eventId },
      { $setOnInsert: { customerId, type: event.type, data } }, { upsert: true });
    await bus.publish(TOPICS.notification, envelope('notification.created', event.tenantId, { customerId, type: event.type, ...data }, `n-${event.eventId}`));
  };
}

/* ---- audit consumer: records every event (no personal data) ---- */
export const auditHandler = async (event, topic) => {
  await AuditEvent.updateOne({ eventId: event.eventId, topic },
    { $setOnInsert: { type: event.type, requestId: event.requestId } }, { upsert: true });
};

export async function startWorkers(bus) {
  await bus.subscribe('pipeline', [TOPICS.received], pipelineHandler(bus));
  await bus.subscribe('executor', [TOPICS.confirmed], executorHandler(bus));
  await bus.subscribe('notification', [TOPICS.invoice, TOPICS.payment, TOPICS.domain], notificationHandler(bus));
  await bus.subscribe('audit', Object.values(TOPICS).filter((t) => t !== TOPICS.dead), auditHandler);
}
