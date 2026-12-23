import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import client from 'prom-client';
import { config } from './config.js';
import { authRoutes } from './routes/auth.js';
import { ownerRoutes } from './routes/owner.js';
import { customerRoutes } from './routes/customer.js';
import { runWithContext } from './lib/context.js';
import { logger } from './lib/logger.js';

client.collectDefaultMetrics();
const latency = new client.Histogram({ name: 'http_request_seconds', help: 'HTTP latency', labelNames: ['method', 'route', 'status'] });

export function createApp(deps) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));
  app.use((req, res, next) => {
    const given = req.get('x-request-id');
    req.requestId = /^[\w-]{8,64}$/.test(given || '') ? given : crypto.randomUUID();
    res.set('x-request-id', req.requestId);
    const end = latency.startTimer();
    res.on('finish', () => {
      const route = req.route ? req.baseUrl + req.route.path : 'other';
      end({ method: req.method, route, status: res.statusCode });
      runWithContext({ requestId: req.requestId }, () => logger.info({ method: req.method, route, status: res.statusCode }, 'request'));
    });
    runWithContext({ requestId: req.requestId }, next);
  });

  app.get('/health', (req, res) => res.json({ ok: mongoose.connection.readyState === 1 }));
  app.get('/metrics', async (req, res) => {
    res.set('content-type', client.register.contentType).send(await client.register.metrics());
  });

  app.use('/api', rateLimit({ windowMs: 60_000, limit: config.rateLimitMax, standardHeaders: true, legacyHeaders: false }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '20kb' }));
  app.use('/api/auth', authRoutes());
  app.use('/api/owner', ownerRoutes(deps));
  app.use('/api/customer', customerRoutes());
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = err.status || err.statusCode || 500;
    if (status >= 500 && status !== 503) logger.error({ err: err.message }, 'request failed');
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
  });
  return app;
}
