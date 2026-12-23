import pino from 'pino';
import { getContext } from './context.js';

/** Mask any long digit run (phone numbers, OTPs) before it reaches the logs. */
export const mask = (s) => String(s).replace(/\+?\d[\d -]{5,}\d/g, (m) => `***${m.replace(/\D/g, '').slice(-3)}`);

export const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: ['req.headers.authorization', '*.phone', '*.code', '*.token', 'phone', 'code', 'token'],
  mixin: () => {
    const { requestId, tenantId } = getContext();
    return { requestId, tenantId };
  },
  hooks: {
    logMethod(args, method) {
      method.apply(this, args.map((a) => (typeof a === 'string' ? mask(a) : a)));
    },
  },
});
