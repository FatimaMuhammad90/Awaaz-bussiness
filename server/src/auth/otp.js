import crypto from 'node:crypto';
import { Otp } from '../db/models.js';
import { config } from '../config.js';
import { HttpError } from '../lib/errors.js';
import { logger, mask } from '../lib/logger.js';

const TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60_000;
const MAX_SENDS = 3;

/** OTP delivery interface: plug a real SMS provider in by implementing send(). */
export class ConsoleOtpSender {
  async send(phone, code) {
    // Development only: the one place where a code is printed.
    if (!config.production) process.stdout.write(`[DEV OTP] ${mask(phone)} -> ${code}\n`);
    else logger.warn('No SMS provider configured');
  }
}

let sender = new ConsoleOtpSender();
export const setOtpSender = (s) => { sender = s; };

const hash = (phone, role, code) =>
  crypto.createHmac('sha256', config.otpPepper).update(`${phone}:${role}:${code}`).digest('hex');

export async function requestOtp(phone, role) {
  const now = Date.now();
  const prev = await Otp.findOne({ phone, role }).lean();
  const sentAt = (prev?.sentAt || []).filter((d) => now - d.getTime() < WINDOW_MS);
  if (sentAt.length >= MAX_SENDS) throw new HttpError(429, 'Too many codes requested. Wait 15 minutes.');
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await Otp.updateOne({ phone, role }, {
    codeHash: hash(phone, role, code),
    attempts: 0,
    sentAt: [...sentAt, new Date(now)],
    expiresAt: new Date(now + TTL_MS),
    purgeAt: new Date(now + WINDOW_MS),
  }, { upsert: true });
  await sender.send(phone, code);
}

export async function verifyOtp(phone, role, code) {
  // Count the attempt atomically so parallel guesses cannot exceed the limit.
  const otp = await Otp.findOneAndUpdate(
    { phone, role, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS }, codeHash: { $ne: null } },
    { $inc: { attempts: 1 } }, { new: true },
  );
  if (!otp) throw new HttpError(401, 'Code expired or too many attempts');
  const a = Buffer.from(otp.codeHash, 'hex');
  const b = Buffer.from(hash(phone, role, code), 'hex');
  if (!crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Wrong code');
  const used = await Otp.updateOne({ _id: otp._id, codeHash: otp.codeHash }, { codeHash: null });
  if (!used.modifiedCount) throw new HttpError(401, 'Code already used');
}
