import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { RefreshToken } from '../db/models.js';
import { HttpError } from '../lib/errors.js';
import { runWithContext } from '../lib/context.js';

const REFRESH_DAYS = 14;
const algorithms = ['HS256'];

export async function issueTokens({ sub, role, tenantId }) {
  const claims = { sub, role, ...(tenantId && { tenantId }) };
  const jti = crypto.randomUUID();
  await RefreshToken.create({ jti, subject: sub, expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400_000) });
  return {
    role,
    accessToken: jwt.sign(claims, config.jwtAccessSecret, { expiresIn: '15m' }),
    refreshToken: jwt.sign({ ...claims, jti }, config.jwtRefreshSecret, { expiresIn: `${REFRESH_DAYS}d` }),
  };
}

export const verifyAccess = (token) => jwt.verify(token, config.jwtAccessSecret, { algorithms });

/** Refresh tokens rotate: each one can be used once. */
export async function rotateRefresh(token) {
  let p;
  try { p = jwt.verify(token, config.jwtRefreshSecret, { algorithms }); } catch { throw new HttpError(401, 'Invalid token'); }
  const { deletedCount } = await RefreshToken.deleteOne({ jti: p.jti });
  if (!deletedCount) throw new HttpError(401, 'Token already used');
  return issueTokens(p);
}

export async function revokeRefresh(token) {
  try {
    const p = jwt.verify(token, config.jwtRefreshSecret, { algorithms });
    await RefreshToken.deleteOne({ jti: p.jti });
  } catch { /* already invalid */ }
}

/** Authenticates and authorises. The tenant comes ONLY from the verified token. */
export const requireRole = (role) => (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(new HttpError(401, 'Login required'));
  try { req.user = verifyAccess(token); } catch { return next(new HttpError(401, 'Invalid or expired token')); }
  if (req.user.role !== role) return next(new HttpError(403, 'Not allowed for this role'));
  if (role === 'owner') return runWithContext({ tenantId: req.user.tenantId }, next);
  return next();
};
