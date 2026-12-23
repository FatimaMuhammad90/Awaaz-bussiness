import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { connectDb } from './db/models.js';
import { createBus } from './bus/index.js';
import { createCache } from './lib/cache.js';
import { createApp } from './app.js';
import { attachRealtime } from './realtime.js';
import { startWorkers } from './consumers/index.js';
import { logger } from './lib/logger.js';

await connectDb(config.mongoUrl);
const deps = { bus: createBus(), cache: createCache() };
const server = http.createServer(createApp(deps));
await attachRealtime(server, deps);
// With the in-memory bus everything runs in this one process.
if (config.bus === 'memory') await startWorkers(deps.bus);
server.listen(config.port, () => logger.info(`API on :${config.port} (bus=${config.bus}, ai=${config.aiMode})`));

// Retention safety net: delete any audio older than 10 minutes.
setInterval(async () => {
  for (const f of await fs.readdir(config.uploadDir).catch(() => [])) {
    const p = path.join(config.uploadDir, f);
    const s = await fs.stat(p).catch(() => null);
    if (s && Date.now() - s.mtimeMs > 600_000) await fs.rm(p, { force: true });
  }
}, 60_000).unref();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await deps.bus.stop(); process.exit(0); });
