import mongoose from 'mongoose';
import { tenantPlugin } from './tenantPlugin.js';

const { Schema, model } = mongoose;
const Id = Schema.Types.ObjectId;
const opts = { timestamps: true };

function tenantModel(name, fields, indexes = []) {
  const schema = new Schema(fields, opts);
  schema.plugin(tenantPlugin);

  for (const [keys, o] of indexes) schema.index(keys, o);

  return model(name, schema);
}

/* ---- Global collections (needed before a tenant is known) ---- */
export const Business = model('Business', new Schema({
  ownerPhone: { type: String, required: true, unique: true },

  name: { type: String, default: '' },
  
  lang: { type: String, default: '' },
}, opts));

const otpSchema = new Schema({
  phone: String, role: String, codeHash: String, attempts: { type: Number, default: 0 },
  sentAt: [Date], expiresAt: Date, purgeAt: Date,
});
otpSchema.index({ phone: 1, role: 1 }, { unique: true });
otpSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });
export const Otp = model('Otp', otpSchema);

const refreshSchema = new Schema({ jti: { type: String, unique: true }, subject: String, expiresAt: Date });
refreshSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RefreshToken = model('RefreshToken', refreshSchema);

/** phone -> (business, customer). Lets a customer see invoices from several businesses. */
const linkSchema = new Schema({ phone: String, businessId: Id, customerId: Id });
linkSchema.index({ phone: 1, businessId: 1, customerId: 1 }, { unique: true });
export const CustomerLink = model('CustomerLink', linkSchema);

const processedSchema = new Schema({ key: { type: String, unique: true }, at: { type: Date, default: Date.now } });
processedSchema.index({ at: 1 }, { expireAfterSeconds: 14 * 86400 });
export const ProcessedEvent = model('ProcessedEvent', processedSchema);

/* ---- Tenant collections ---- */
export const Customer = tenantModel('Customer', {
  name: { type: String, required: true },
  nameKey: { type: String, required: true },
  phone: String,
}, [
  [{ tenantId: 1, nameKey: 1 }],
  [{ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } }],
]);

export const Product = tenantModel('Product', {
  name: String, nameKey: String, qty: { type: Number, default: 0 }, price: { type: Number, default: 0 },
}, [[{ tenantId: 1, nameKey: 1 }, { unique: true }]]);

export const Invoice = tenantModel('Invoice', {
  number: { type: Number, required: true },
  customerId: { type: Id, required: true },
  items: [{ _id: false, name: String, qty: Number, price: Number }],
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true },
  paid: { type: Number, default: 0 },
  status: { type: String, enum: ['unpaid', 'partly_paid', 'paid'], default: 'unpaid' },
  date: { type: Date, default: Date.now },
}, [
  [{ tenantId: 1, number: 1 }, { unique: true }],
  [{ tenantId: 1, date: -1 }],
  [{ tenantId: 1, customerId: 1, date: -1 }],
  [{ tenantId: 1, status: 1, customerId: 1 }],
]);

export const Payment = tenantModel('Payment', {
  customerId: Id, amount: Number, allocations: [{ _id: false, invoiceId: Id, amount: Number }],
}, [[{ tenantId: 1, customerId: 1, createdAt: -1 }], [{ tenantId: 1, createdAt: -1 }]]);

export const Reminder = tenantModel('Reminder', { customerId: Id, amountDue: Number },
  [[{ tenantId: 1, customerId: 1, createdAt: -1 }]]);

export const Counter = tenantModel('Counter', { name: String, value: { type: Number, default: 0 } },
  [[{ tenantId: 1, name: 1 }, { unique: true }]]);

export const Command = tenantModel('Command', {
  status: {
    type: String,
    enum: ['listening', 'understanding', 'ready', 'needs_info', 'needs_choice', 'unsupported', 'unclear',
      'answered', 'confirmed', 'done', 'failed', 'cancelled', 'expired', 'superseded'],
    default: 'listening',
  },
  parentId: Id,
  lang: String,
  transcript: String,
  english: String,
  actions: { type: Array, default: [] }, // [{ intent, params, summary, choices }]
  message: String,
  results: Array, // English, for logs and tests
  data: Array, // [{ code, vals }] the owner screen renders these in the owner's language
  messageCode: String,
  missing: Array,
  outbox: Array, // domain events to publish after the DB commit
  expiresAt: Date,
}, [[{ tenantId: 1, createdAt: -1 }]]);

export const Notification = tenantModel('Notification', {
  customerId: Id, type: String, data: Object, eventId: String,
}, [[{ tenantId: 1, customerId: 1, createdAt: -1 }], [{ tenantId: 1, eventId: 1 }, { unique: true }]]);

export const AuditEvent = tenantModel('AuditEvent', {
  eventId: String, topic: String, type: String, requestId: String,
}, [[{ tenantId: 1, eventId: 1, topic: 1 }, { unique: true }]]);

export const allModels = () => Object.values(mongoose.models);

export async function connectDb(url) {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 10000 });
  // Create collections and indexes up front (needed before using transactions).
  for (const m of allModels()) await m.init();
}
