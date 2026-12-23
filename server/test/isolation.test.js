import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { setup } from './helpers.js';
import { Customer, Invoice } from '../src/db/models.js';
import { runAsTenant } from '../src/lib/context.js';
import { verifyAccess } from '../src/auth/tokens.js';

let t; let a; let b; let aTenant; let bTenant; let aCommand;
before(async () => {
  t = await setup();
  a = await t.login('03011111111');
  b = await t.login('03012222222');
  aTenant = verifyAccess(a.accessToken).tenantId;
  bTenant = verifyAccess(b.accessToken).tenantId;
  await t.run(a, 'Add a new customer, Ahmed, phone number 0302-1234567');
  aCommand = await t.run(a, 'Send an invoice of Rs. 700 to Ahmed for cloth');
});
after(async () => { await t.teardown(); setTimeout(() => process.exit(), 200).unref(); });

test('1. B cannot read A invoices, customers or dashboard', async () => {
  assert.deepEqual((await t.api.get('/api/owner/invoices').set(b.auth)).body, []);
  assert.deepEqual((await t.api.get('/api/owner/customers').set(b.auth)).body, []);
  assert.equal((await t.api.get('/api/owner/dashboard').set(b.auth)).body.sales, 0);
});
test('2. B cannot read, confirm or cancel A command by id', async () => {
  await t.api.get(`/api/owner/commands/${aCommand.id}`).set(b.auth).expect(404);
  await t.api.post(`/api/owner/commands/${aCommand.id}/confirm`).set(b.auth).expect(409);
  await t.api.post(`/api/owner/commands/${aCommand.id}/cancel`).set(b.auth).expect(409);
});
test('3. a query without tenant context is refused', async () => {
  await assert.rejects(() => Invoice.find().exec(), /Tenant context missing/);
});
test('4. a client cannot choose the tenant', async () => {
  const res = await t.api.get(`/api/owner/invoices?tenantId=${aTenant}`).set({ ...b.auth, 'x-tenant-id': aTenant });
  assert.deepEqual(res.body, []);
  await runAsTenant(bTenant, async () => assert.equal((await Invoice.find({ tenantId: aTenant })).length, 0));
});
test('5. uniqueness is per tenant: B can reuse number 1 and the same phone', async () => {
  await t.run(b, 'Add a new customer, Ahmed, phone number 0302-1234567');
  await t.run(b, 'Send an invoice of Rs. 900 to Ahmed for thread');
  const [inv] = (await t.api.get('/api/owner/invoices').set(b.auth)).body;
  assert.equal(inv.number, 1);
});
test('6. writes across tenants are refused', async () => {
  await runAsTenant(bTenant, async () => {
    await assert.rejects(() => Customer.create({ tenantId: aTenant, name: 'x', nameKey: 'x' }), /Cross-tenant/);
    await assert.rejects(() => Customer.updateMany({}, { tenantId: aTenant }).exec(), /cannot be changed/);
  });
});
test('7. B socket never receives A events', async () => {
  const socket = ioc(`http://localhost:${t.server.address().port}`, { auth: { token: b.accessToken }, transports: ['websocket'] });
  await new Promise((r) => socket.on('connect', r));
  let count = 0;
  socket.onAny(() => count++);
  await t.run(a, 'Add 1 box of pins');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(count, 0);
  socket.close();
});
