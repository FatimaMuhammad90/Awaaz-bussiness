import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireRole } from '../auth/tokens.js';
import { Business, Command, Customer, Invoice, Payment, Product } from '../db/models.js';
import { catalogue, nameKey, startOfToday, dueByCustomer } from '../actions/catalogue.js';
import { TOPICS, envelope } from '../bus/index.js';
import { transcribe } from '../nlu/ai.js';
import { config, LANGS } from '../config.js';
import { HttpError, wrap } from '../lib/errors.js';
import { getContext, runWithContext } from '../lib/context.js';

/** Check the real file signature, not the client's Content-Type. */
export function looksLikeAudio(b) {
  if (b.length < 12) return false;
  const s = b.toString('latin1', 0, 12);
  return s.startsWith('\x1a\x45\xdf\xa3') // webm
    || s.startsWith('OggS') || (s.startsWith('RIFF') && s.slice(8) === 'WAVE')
    || s.slice(4, 8) === 'ftyp' || s.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxAudioBytes, files: 1, fields: 5 } });
// multer loses the async context, so restore the tenant from the verified token.
const audio = (req, res, next) => upload.single('audio')(req, res, (err) => {
  if (err) return next(new HttpError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'Bad audio upload'));
  return runWithContext({ tenantId: req.user.tenantId, requestId: req.requestId }, next);
});

async function saveAudio(file) {
  if (!file || !looksLikeAudio(file.buffer)) throw new HttpError(400, 'An audio recording is required');
  await fs.mkdir(config.uploadDir, { recursive: true });
  const p = path.resolve(config.uploadDir, crypto.randomUUID());
  await fs.writeFile(p, file.buffer, { mode: 0o600 });
  return p;
}

const objectId = (v) => {
  if (!mongoose.isValidObjectId(v)) throw new HttpError(404, 'Not found');
  return v;
};

export function ownerRoutes({ bus, cache }) {
  const r = express.Router();
  r.use(requireRole('owner'));
  const tenant = () => getContext().tenantId;

  r.get('/me', wrap(async (req, res) => {
    const b = await Business.findById(tenant()).lean();
    res.json({ name: b.name, lang: b.lang, languages: LANGS, mode: config.aiMode });
  }));

  r.put('/me/language', wrap(async (req, res) => {
    if (!LANGS.includes(req.body?.lang)) throw new HttpError(400, 'Unsupported language');
    await Business.updateOne({ _id: tenant() }, { lang: req.body.lang });
    res.json({ lang: req.body.lang });
  }));

  r.post('/me/name', audio, wrap(async (req, res) => {
    const audioPath = await saveAudio(req.file);
    try {
      const b = await Business.findById(tenant()).lean();
      const t = await transcribe({ audioPath, lang: b.lang || 'urd', mockText: req.body.mockText });
      if (!t.clear) throw new HttpError(422, 'Please say the name again');
      const name = t.transcript.slice(0, 80);
      await Business.updateOne({ _id: tenant() }, { name });
      res.json({ name });
    } finally { await fs.rm(audioPath, { force: true }); }
  }));

  async function submit(res, { audioPath, text, parentId }) {
    const b = await Business.findById(tenant()).lean();
    if (parentId) objectId(parentId);
    const cmd = await Command.create({ lang: b.lang || 'urd', parentId: parentId || undefined });
    try {
      await bus.publish(TOPICS.received, envelope('voice.command.received', tenant(), { commandId: String(cmd._id), audioPath, text }));
    } catch {
      await Command.updateOne({ _id: cmd._id }, { status: 'failed', message: 'Voice commands are not available right now', messageCode: 'unavailable' });
      if (audioPath) await fs.rm(audioPath, { force: true });
      throw new HttpError(503, 'Voice commands are not available right now. Everything else still works.');
    }
    res.status(202).json({ id: String(cmd._id), status: 'listening' });
  }

  r.post('/commands', audio, wrap(async (req, res) => {
    const audioPath = await saveAudio(req.file);
    await submit(res, { audioPath, parentId: req.body.parentId, text: config.aiMode === 'mock' ? req.body.mockText : undefined });
  }));

  // Fallback: inject English text to test without a microphone, GPU or internet.
  r.post('/commands/text', wrap(async (req, res) => {
    if (config.production && config.aiMode !== 'mock') throw new HttpError(404, 'Not found');
    const body = z.object({ text: z.string().min(1).max(500), parentId: z.string().optional() }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, 'text is required');
    await submit(res, body.data);
  }));

  const view = (c) => ({
    id: String(c._id), status: c.status === 'ready' && c.expiresAt < new Date() ? 'expired' : c.status,
    transcript: c.transcript, actions: c.actions, message: c.message, results: c.results, data: c.data, messageCode: c.messageCode, missing: c.missing,
    expiresAt: c.expiresAt, createdAt: c.createdAt,
  });

  r.get('/commands', wrap(async (req, res) => {
    res.json((await Command.find().sort({ createdAt: -1 }).limit(20).lean()).map(view));
  }));
  r.get('/commands/:id', wrap(async (req, res) => {
    const c = await Command.findById(objectId(req.params.id)).lean();
    if (!c) throw new HttpError(404, 'Not found');
    res.json(view(c));
  }));

  r.post('/commands/:id/choose', wrap(async (req, res) => {
    const cmd = await Command.findOne({ _id: objectId(req.params.id), status: 'needs_choice', expiresAt: { $gt: new Date() } });
    if (!cmd) throw new HttpError(409, 'Nothing to choose');
    const { index, customerId } = req.body || {};
    const actions = structuredClone(cmd.toObject().actions);
    const action = actions[index];
    if (!action?.choices) throw new HttpError(400, 'Invalid choice');
    if (customerId === 'new') {
      const name = action.params.customer;
      for (const a of actions) if (a.choices && nameKey(a.params.customer) === nameKey(name)) delete a.choices;
      actions.unshift({ intent: 'create_customer', params: { name }, icon: catalogue.create_customer.icon, kind: 'write', summary: catalogue.create_customer.summary({ name }) });
    } else {
      const picked = action.choices.find((c) => c.id === customerId);
      if (!picked) throw new HttpError(400, 'Invalid choice');
      action.customerId = picked.id;
      delete action.choices;
    }
    cmd.actions = actions;
    cmd.status = actions.some((a) => a.choices) ? 'needs_choice' : 'ready';
    cmd.expiresAt = new Date(Date.now() + config.confirmTtlMs);
    await cmd.save();
    res.json(view(cmd));
  }));

  // Nothing runs before this call.
  r.post('/commands/:id/confirm', wrap(async (req, res) => {
    const id = objectId(req.params.id);
    const cmd = await Command.findOneAndUpdate(
      { _id: id, status: 'ready', expiresAt: { $gt: new Date() } }, { status: 'confirmed' }, { new: true });
    if (!cmd) throw new HttpError(409, 'This command cannot be confirmed (expired or already handled)');
    try {
      await bus.publish(TOPICS.confirmed, envelope('command.confirmed', tenant(), { commandId: id }, `confirm-${id}`));
    } catch {
      await Command.updateOne({ _id: id, status: 'confirmed' }, { status: 'ready' });
      throw new HttpError(503, 'Voice commands are not available right now. Try again.');
    }
    res.status(202).json({ id, status: 'confirmed' });
  }));

  r.post('/commands/:id/cancel', wrap(async (req, res) => {
    const c = await Command.findOneAndUpdate(
      { _id: objectId(req.params.id), status: { $in: ['ready', 'needs_info', 'needs_choice'] } }, { status: 'cancelled' });
    if (!c) throw new HttpError(409, 'Cannot cancel');
    res.json({ status: 'cancelled' });
  }));

  r.get('/dashboard', wrap(async (req, res) => {
    const { value, hit, ms } = await cache.remember(tenant(), 'dashboard', 60, async () => {
      const since = startOfToday();
      const [s] = await Invoice.aggregate([{ $match: { date: { $gte: since } } }, { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }]);
      const [p] = await Payment.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
      const due = await dueByCustomer();
      return { sales: s?.total || 0, bills: s?.count || 0, received: p?.total || 0, pending: due.reduce((a, d) => a + d.due, 0), debtors: due.length, day: since.toISOString() };
    });
    res.set({ 'X-Cache': hit ? 'HIT' : 'MISS', 'Server-Timing': `dashboard;dur=${ms.toFixed(2)}` });
    res.json(value);
  }));

  // Two queries for any number of invoices (no N+1).
  r.get('/invoices', wrap(async (req, res) => {
    const invoices = await Invoice.find().sort({ date: -1 }).limit(50).lean();
    const customers = await Customer.find({ _id: { $in: invoices.map((i) => i.customerId) } }, 'name').lean();
    const names = new Map(customers.map((c) => [String(c._id), c.name]));
    res.json(invoices.map((i) => ({ id: i._id, number: i.number, customer: names.get(String(i.customerId)), items: i.items, total: i.total, paid: i.paid, status: i.status, date: i.date })));
  }));
  r.get('/customers', wrap(async (req, res) => res.json(await Customer.find({}, 'name phone').sort({ name: 1 }).limit(200).lean())));
  r.get('/products', wrap(async (req, res) => res.json(await Product.find({}, 'name qty price').limit(200).lean())));

  return r;
}
