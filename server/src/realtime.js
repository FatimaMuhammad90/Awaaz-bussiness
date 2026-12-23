import { Server } from 'socket.io';
import { TOPICS } from './bus/index.js';
import { verifyAccess } from './auth/tokens.js';
import { CustomerLink, Command } from './db/models.js';
import { config } from './config.js';

export const ownerRoom = (tenantId) => `tenant:${tenantId}:owner`;
export const customerRoom = (tenantId, customerId) => `tenant:${tenantId}:customer:${customerId}`;

/** Socket.IO with tenant-scoped rooms, fed by the event bus. */
export async function attachRealtime(server, { bus, cache }) {
  const io = new Server(server, { cors: { origin: config.corsOrigin } });
  io.use(async (socket, next) => {
    try {
      const user = verifyAccess(socket.handshake.auth?.token);
      if (user.role === 'owner') socket.data.rooms = [ownerRoom(user.tenantId)];
      else {
        const links = await CustomerLink.find({ phone: user.sub }).lean();
        socket.data.rooms = links.map((l) => customerRoom(l.businessId, l.customerId));
      }
      next();
    } catch { next(new Error('unauthorized')); }
  });
  // Rooms are chosen by the server only; clients cannot join rooms themselves.
  io.on('connection', (socket) => { if (socket.data.rooms.length) socket.join(socket.data.rooms); });

  const topics = [TOPICS.interpreted, TOPICS.invoice, TOPICS.payment, TOPICS.domain, TOPICS.notification];
  await bus.subscribe('realtime', topics, async (event, topic) => {
    const { tenantId, data } = event;
    if (topic === TOPICS.notification) {
      io.to(customerRoom(tenantId, data.customerId)).emit('notification', { type: data.type, ...data });
      return;
    }
    await cache.invalidate(tenantId, 'dashboard');
    if (data.commandId) {
      const c = await Command.findById(data.commandId, 'status').lean();
      io.to(ownerRoom(tenantId)).emit('command', { id: data.commandId, status: c?.status });
    }
  });
  return io;
}
