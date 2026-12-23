import { z } from 'zod';
import { Customer, Product, Invoice, Payment, Reminder, Counter } from '../db/models.js';
import { CustomerLink } from '../db/models.js';
import { requireTenant } from '../db/tenantPlugin.js';
import { normalizePhone } from '../lib/phone.js';

export const nameKey = (s) => String(s).toLowerCase()
  .replace(/\b(mr|mrs|ms|miss|sir|sahib|sahab|bhai)\b\.?/g, '')
  .replace(/\s+/g, ' ').trim();

const money = z.number().positive().max(100_000_000);
const name = z.string().trim().min(1).max(60).refine((s) => nameKey(s).length > 0, 'name required');
const phone = z.string().refine((p) => normalizePhone(p), 'invalid Pakistani mobile number');
const item = z.strictObject({ name, qty: z.number().positive().max(100000).default(1), price: money });
const rs = (n) => `Rs. ${Number(n).toLocaleString('en-US')}`;

export class ActionError extends Error {
  constructor(message, code, vals = {}) {
    super(message);
    this.code = code;
    this.vals = vals;
  }
}

export const startOfToday = () => {
  // Pakistan is UTC+5 all year.
  const offset = 5 * 3600_000;
  return new Date(Math.floor((Date.now() + offset) / 86400_000) * 86400_000 - offset);
};

export const statusFor = (paid, total) => (paid >= total ? 'paid' : paid > 0 ? 'partly_paid' : 'unpaid');

async function nextNumber(session) {
  const c = await Counter.findOneAndUpdate({ name: 'invoice' }, { $inc: { value: 1 } },
    { upsert: true, new: true, session });
  return c.value;
}

export async function dueByCustomer(session) {
  return Invoice.aggregate([
    { $match: { status: { $ne: 'paid' } } },
    { $group: { _id: '$customerId', due: { $sum: { $subtract: ['$total', '$paid'] } } } },
    { $sort: { due: -1 } },
  ]).session(session || null);
}

async function withNames(rows, field) {
  const customers = await Customer.find({ _id: { $in: rows.map((r) => r._id) } }, 'name').lean();
  const map = new Map(customers.map((c) => [String(c._id), c.name]));
  return rows.map((r) => ({ name: map.get(String(r._id)) || '?', [field]: r[field] }));
}

/**
 * THE ACTION CATALOGUE. Only these can ever run.
 * kind 'write' needs owner confirmation; kind 'query' only reads.
 * `customer: true` means params.customer must resolve to exactly one customer.
 */
export const catalogue = {
  create_customer: {
    kind: 'write', icon: '👤', description: 'Add a new customer',
    schema: z.strictObject({ name, phone: phone.optional() }),
    summary: (p) => `Add customer ${p.name}${p.phone ? ` (${p.phone})` : ''}`,
    async run(p, { session }) {
      const num = p.phone ? normalizePhone(p.phone) : undefined;
      if (num && await Customer.exists({ phone: num }).session(session)) {
        throw new ActionError('A customer with this phone number already exists', 'phone_used');
      }
      const [c] = await Customer.create([{ name: p.name, nameKey: nameKey(p.name), phone: num }], { session });
      if (num) await CustomerLink.create([{ phone: num, businessId: requireTenant(), customerId: c._id }], { session });
      return { text: `Customer ${c.name} added`, vals: { name: c.name }, events: [] };
    },
  },

  set_customer_phone: {
    kind: 'write', icon: '📱', description: "Save or change an existing customer's phone number", customer: true,
    schema: z.strictObject({ customer: name, phone }),
    summary: (p) => `Set ${p.customer}'s phone to ${p.phone}`,
    async run(p, { session, customer }) {
      const num = normalizePhone(p.phone);
      if (await Customer.exists({ phone: num, _id: { $ne: customer._id } }).session(session)) {
        throw new ActionError('Another customer already has this number', 'phone_used');
      }
      await Customer.updateOne({ _id: customer._id }, { phone: num }, { session });
      const businessId = requireTenant();
      await CustomerLink.deleteMany({ businessId, customerId: customer._id }, { session });
      await CustomerLink.create([{ phone: num, businessId, customerId: customer._id }], { session });
      return { text: `Phone saved for ${customer.name}`, vals: { name: customer.name }, events: [] };
    },
  },

  create_invoice: {
    kind: 'write', icon: '🧾', description: 'Create and send an invoice to a customer', customer: true,
    schema: z.strictObject({ customer: name, items: z.array(item).min(1).max(20) }),
    summary: (p) => `Invoice ${p.customer}: ${p.items.map((i) => `${i.qty} × ${i.name} @ ${rs(i.price)}`).join(', ')}`,
    async run(p, { session, customer }) {
      const total = p.items.reduce((s, i) => s + i.qty * i.price, 0);
      const number = await nextNumber(session);
      const [inv] = await Invoice.create([{ number, customerId: customer._id, items: p.items, total }], { session });
      // Reduce stock only for items that are tracked, and never below zero.
      for (const i of p.items) {
        await Product.updateOne({ nameKey: nameKey(i.name), qty: { $gte: i.qty } }, { $inc: { qty: -i.qty } }, { session });
      }
      return {
        text: `Invoice #${number} of ${rs(total)} sent to ${customer.name}`,
        vals: { number, total, name: customer.name },
        events: [{ type: 'invoice.created', customerId: String(customer._id), data: { invoiceId: String(inv._id), number, total } }],
      };
    },
  },

  record_payment: {
    kind: 'write', icon: '💵', description: 'Record money received from a customer', customer: true,
    schema: z.strictObject({ customer: name, amount: money }),
    summary: (p) => `${p.customer} paid ${rs(p.amount)}`,
    async run(p, { session, customer }) {
      const open = await Invoice.find({ customerId: customer._id, status: { $ne: 'paid' } }).sort({ date: 1 }).session(session);
      const due = open.reduce((s, i) => s + i.total - i.paid, 0);
      if (p.amount > due) throw new ActionError(`${customer.name} only owes ${rs(due)}`, 'over_due', { name: customer.name, due });
      let left = p.amount;
      const allocations = [];
      for (const inv of open) { // oldest invoice first
        if (left <= 0) break;
        const amount = Math.min(left, inv.total - inv.paid);
        inv.paid += amount;
        inv.status = statusFor(inv.paid, inv.total);
        await inv.save({ session });
        allocations.push({ invoiceId: inv._id, amount });
        left -= amount;
      }
      await Payment.create([{ customerId: customer._id, amount: p.amount, allocations }], { session });
      return {
        text: `${rs(p.amount)} received from ${customer.name}. Remaining: ${rs(due - p.amount)}`,
        vals: { name: customer.name, amount: p.amount, due: due - p.amount },
        events: [{ type: 'payment.recorded', customerId: String(customer._id), data: { amount: p.amount, due: due - p.amount } }],
      };
    },
  },

  apply_discount: {
    kind: 'write', icon: '🏷️', description: "Take money off a customer's most recent unpaid bill", customer: true,
    schema: z.strictObject({ customer: name, amount: money }),
    summary: (p) => `${rs(p.amount)} off ${p.customer}'s last bill`,
    async run(p, { session, customer }) {
      const inv = await Invoice.findOne({ customerId: customer._id, status: { $ne: 'paid' } }).sort({ date: -1 }).session(session);
      if (!inv) throw new ActionError(`${customer.name} has no unpaid bill`, 'no_due', { name: customer.name });
      if (p.amount > inv.total - inv.paid) throw new ActionError('Discount is larger than the remaining bill', 'discount_big');
      inv.total -= p.amount;
      inv.discount += p.amount;
      inv.status = statusFor(inv.paid, inv.total);
      await inv.save({ session });
      return {
        text: `Discount given on invoice #${inv.number}. New total ${rs(inv.total)}`,
        vals: { number: inv.number, total: inv.total, name: customer.name },
        events: [{ type: 'invoice.updated', customerId: String(customer._id), data: { number: inv.number, total: inv.total } }],
      };
    },
  },

  add_stock: {
    kind: 'write', icon: '📦', description: 'Add stock of a product and optionally set its price',
    schema: z.strictObject({ name, qty: z.number().positive().max(1_000_000), price: money.optional() }),
    summary: (p) => `Add ${p.qty} × ${p.name}${p.price ? ` @ ${rs(p.price)}` : ''} to stock`,
    async run(p, { session }) {
      const r = await Product.findOneAndUpdate({ nameKey: nameKey(p.name) },
        { $inc: { qty: p.qty }, $setOnInsert: { name: p.name }, ...(p.price && { $set: { price: p.price } }) },
        { upsert: true, new: true, session });
      return { text: `${r.name}: ${r.qty} in stock`, vals: { name: r.name, qty: r.qty }, events: [{ type: 'stock.updated', data: { name: r.name, qty: r.qty } }] };
    },
  },

  send_reminder: {
    kind: 'write', icon: '🔔', description: 'Remind a customer about pending payment', customer: true,
    schema: z.strictObject({ customer: name }),
    summary: (p) => `Send payment reminder to ${p.customer}`,
    async run(p, { session, customer }) {
      const rows = await dueByCustomer(session);
      const due = rows.find((r) => String(r._id) === String(customer._id))?.due || 0;
      if (!due) throw new ActionError(`${customer.name} has nothing pending`, 'no_due', { name: customer.name });
      await Reminder.create([{ customerId: customer._id, amountDue: due }], { session });
      return {
        text: `Reminder for ${rs(due)} sent to ${customer.name}`,
        vals: { name: customer.name, due },
        events: [{ type: 'reminder.sent', customerId: String(customer._id), data: { due } }],
      };
    },
  },

  sales_today: {
    kind: 'query', icon: '📈', description: 'How much was sold and received today',
    schema: z.strictObject({}),
    summary: () => "Today's sales",
    async run() {
      const since = startOfToday();
      const [s] = await Invoice.aggregate([{ $match: { date: { $gte: since } } }, { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }]);
      const [r] = await Payment.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
      return {
        text: `Today: sales ${rs(s?.total || 0)} (${s?.count || 0} bills), received ${rs(r?.total || 0)}`,
        vals: { sales: s?.total || 0, bills: s?.count || 0, received: r?.total || 0 },
      };
    },
  },

  who_owes: {
    kind: 'query', icon: '📒', description: 'List customers who still owe money',
    schema: z.strictObject({}),
    summary: () => 'Who owes money',
    async run() {
      const rows = await withNames((await dueByCustomer()).slice(0, 10), 'due');
      return { text: rows.length ? rows.map((r) => `${r.name}: ${rs(r.due)}`).join(', ') : 'Nobody owes money', vals: { rows } };
    },
  },

  customer_balance: {
    kind: 'query', icon: '🔎', description: 'How much one customer owes', customer: true,
    schema: z.strictObject({ customer: name }),
    summary: (p) => `${p.customer}'s balance`,
    async run(p, { customer }) {
      const due = (await dueByCustomer()).find((r) => String(r._id) === String(customer._id))?.due || 0;
      return { text: `${customer.name} owes ${rs(due)}`, vals: { name: customer.name, due } };
    },
  },

  best_customer: {
    kind: 'query', icon: '⭐', description: 'Customer who bought the most this month',
    schema: z.strictObject({}),
    summary: () => 'Best customer this month',
    async run() {
      const d = new Date(Date.now() + 5 * 3600_000);
      const since = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 5 * 3600_000);
      const rows = await Invoice.aggregate([{ $match: { date: { $gte: since } } }, { $group: { _id: '$customerId', total: { $sum: '$total' } } }, { $sort: { total: -1 } }, { $limit: 1 }]);
      const [best] = await withNames(rows, 'total');
      return { text: best ? `Best customer: ${best.name} (${rs(best.total)})` : 'No sales this month', vals: { rows: best ? [best] : [] } };
    },
  },

  stock_check: {
    kind: 'query', icon: '🗃️', description: 'How much stock of one product (or all products) is left',
    schema: z.strictObject({ name: name.optional() }),
    summary: (p) => (p.name ? `Stock of ${p.name}` : 'All stock'),
    async run(p) {
      const rows = await Product.find(p.name ? { nameKey: nameKey(p.name) } : {}).limit(20).lean();
      return {
        text: rows.length ? rows.map((r) => `${r.name}: ${r.qty} @ ${rs(r.price)}`).join(', ') : 'No such stock recorded',
        vals: { rows: rows.map((r) => ({ name: r.name, qty: r.qty, price: r.price })) },
      };
    },
  },
};

export const catalogueForModel = () => Object.entries(catalogue).map(([intent, a]) => ({
  intent, description: a.description, params: z.toJSONSchema(a.schema, { io: 'input' }),
}));
