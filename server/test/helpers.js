import http from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { connectDb, allModels, Command, Business } from '../src/db/models.js';
import { MemoryBus } from '../src/bus/index.js';
import { createCache } from '../src/lib/cache.js';
import { createApp } from '../src/app.js';
import { startWorkers } from '../src/consumers/index.js';
import { attachRealtime } from '../src/realtime.js';
import { setOtpSender } from '../src/auth/otp.js';

const base = process.env.TEST_MONGO_URL || 'mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true';

export async function setup() {
  const url = new URL(base);
  url.pathname = `/awaaz_test_${process.pid}`;
  await connectDb(url.toString());
  const codes = new Map();
  setOtpSender({ send: async (phone, code) => codes.set(phone, code) });
  const bus = new MemoryBus();
  const cache = createCache();
  const app = createApp({ bus, cache });
  const server = http.createServer(app);
  await attachRealtime(server, { bus, cache });
  await startWorkers(bus);
  await new Promise((r) => server.listen(0, r));
  const api = request(server);

  async function login(phone, role = 'owner') {
    await api.post('/api/auth/otp/request').send({ phone, role }).expect(200);
    const code = codes.get(`+92${phone.slice(1)}`);
    const res = await api.post('/api/auth/otp/verify').send({ phone, role, code }).expect(200);
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    return { ...res.body, auth };
  }

  /** Inject text, wait for the pipeline, return the command view. */
  async function say(user, text, parentId) {
    const r = await api.post('/api/owner/commands/text').set(user.auth).send({ text, parentId }).expect(202);
    await bus.idle();
    return (await api.get(`/api/owner/commands/${r.body.id}`).set(user.auth).expect(200)).body;
  }
  async function confirm(user, id) {
    await api.post(`/api/owner/commands/${id}/confirm`).set(user.auth).expect(202);
    await bus.idle();
    return (await api.get(`/api/owner/commands/${id}`).set(user.auth).expect(200)).body;
  }
  const run = async (user, text) => {
    const c = await say(user, text);
    if (c.status !== 'ready') throw new Error(`not ready: ${c.status} ${c.message}`);
    return confirm(user, c.id);
  };

  async function teardown() {
    await bus.stop();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
    cache.close();
    server.closeAllConnections();
    server.close();
    // socket.io keeps timers; close what is left.
  }
  return { api, bus, cache, server, codes, login, say, confirm, run, teardown, Command, Business, allModels };
}
