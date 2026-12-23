import { config } from './config.js';
import { connectDb } from './db/models.js';
import { createBus } from './bus/index.js';
import { startWorkers } from './consumers/index.js';
import { logger } from './lib/logger.js';

await connectDb(config.mongoUrl);
const bus = createBus();

await startWorkers(bus);

logger.info('workers started');

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await bus.stop(); process.exit(0); });
