import express from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requestOtp, verifyOtp } from '../auth/otp.js';
import { issueTokens, rotateRefresh, revokeRefresh } from '../auth/tokens.js';
import { Business } from '../db/models.js';
import { normalizePhone } from '../lib/phone.js';
import { HttpError, wrap } from '../lib/errors.js';

const phoneRole = z.object({ phone: z.string().max(20), role: z.enum(['owner', 'customer']) });

function parse(schema, body) {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, 'Invalid input');
  const phone = r.data.phone === undefined ? undefined : normalizePhone(r.data.phone);
  if (phone === null) throw new HttpError(400, 'Invalid phone number');
  return { ...r.data, phone };
}

export function authRoutes() {
  const r = express.Router();
  r.use(rateLimit({ windowMs: 15 * 60_000, limit: Number(process.env.AUTH_RATE_LIMIT || 50), standardHeaders: true, legacyHeaders: false }));

  r.post('/otp/request', wrap(async (req, res) => {
    const { phone, role } = parse(phoneRole, req.body);
    await requestOtp(phone, role);
    res.json({ sent: true });
  }));

  r.post('/otp/verify', wrap(async (req, res) => {
    const { phone, role, code } = parse(phoneRole.extend({ code: z.string().regex(/^\d{6}$/) }), req.body);
    await verifyOtp(phone, role, code);
    if (role === 'customer') return res.json(await issueTokens({ sub: phone, role }));
    // A new phone number creates a new business on first login.
    const business = await Business.findOneAndUpdate({ ownerPhone: phone }, {}, { upsert: true, new: true });
    const id = String(business._id);
    res.json(await issueTokens({ sub: id, role, tenantId: id }));
  }));

  const token = z.object({ refreshToken: z.string() });
  r.post('/refresh', wrap(async (req, res) => {
    const body = token.safeParse(req.body);
    if (!body.success) throw new HttpError(400, 'Invalid input');
    res.json(await rotateRefresh(body.data.refreshToken));
  }));
  r.post('/logout', wrap(async (req, res) => {
    await revokeRefresh(String(req.body?.refreshToken || ''));
    res.json({ ok: true });
  }));
  return r;
}
