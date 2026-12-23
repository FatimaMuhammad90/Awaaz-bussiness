import express from 'express';
import { requireRole } from '../auth/tokens.js';
import { Business, CustomerLink, Invoice, Payment, Reminder, Notification } from '../db/models.js';
import { runAsTenant } from '../lib/context.js';
import { wrap } from '../lib/errors.js';

export function customerRoutes() {
  const r = express.Router();
  r.use(requireRole('customer'));
  // The phone comes from the verified token. Each business is read inside its own tenant context.
  r.get('/overview', wrap(async (req, res) => {
    const links = await CustomerLink.find({ phone: req.user.sub }).lean();
    const out = [];
    for (const { businessId, customerId } of links) {
      const business = await Business.findById(businessId, 'name').lean();
      const data = await runAsTenant(businessId, async () => ({
        invoices: await Invoice.find({ customerId }, 'number items total paid status date').sort({ date: -1 }).limit(50).lean(),
        payments: await Payment.find({ customerId }, 'amount createdAt').sort({ createdAt: -1 }).limit(50).lean(),
        reminders: await Reminder.find({ customerId }, 'amountDue createdAt').sort({ createdAt: -1 }).limit(20).lean(),
        notifications: await Notification.find({ customerId }, 'type data createdAt').sort({ createdAt: -1 }).limit(20).lean(),
      }));
      out.push({ business: business?.name || 'Shop', ...data });
    }
    res.json(out);
  }));
  return r;
}
