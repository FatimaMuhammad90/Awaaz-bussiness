import test, { before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { setup } from './helpers.js';
import { Command, ProcessedEvent } from '../src/db/models.js';
import { envelope, TOPICS } from '../src/bus/index.js';
import { runAsTenant } from '../src/lib/context.js';
import { verifyAccess } from '../src/auth/tokens.js';

let t; let owner;
before(async () => { t = await setup(); owner = await t.login('03001111111'); });
after(async () => { await t.teardown(); setTimeout(() => process.exit(), 200).unref(); });

describe('authentication', () => {
  test('a wrong code is refused and attempts are limited', async () => {
    const phone = '03002222222';
    await t.api.post('/api/auth/otp/request').send({ phone, role: 'owner' }).expect(200);
    const right = t.codes.get('+923002222222');
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await t.api.post('/api/auth/otp/verify').send({ phone, role: 'owner', code: wrong }).expect(401);
    await t.api.post('/api/auth/otp/verify').send({ phone, role: 'owner', code: right }).expect(401);
  });
  test('code requests are rate limited', async () => {
    const body = { phone: '03003333333', role: 'owner' };
    for (let i = 0; i < 3; i++) await t.api.post('/api/auth/otp/request').send(body).expect(200);
    await t.api.post('/api/auth/otp/request').send(body).expect(429);
  });
  test('refresh tokens rotate', async () => {
    const u = await t.login('03004444444');
    await t.api.post('/api/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    await t.api.post('/api/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
  });
  test('roles are enforced', async () => {
    await t.api.get('/api/owner/me').expect(401);
    await t.api.get('/api/customer/overview').set(owner.auth).expect(403);
  });
});

describe('every catalogue action', () => {
  test('create_customer, only after confirmation', async () => {
    const c = await t.say(owner, 'Add a new customer, Ahmed, phone number 0300-5555555');
    assert.equal(c.status, 'ready');
    assert.equal((await t.api.get('/api/owner/customers').set(owner.auth)).body.length, 0);
    assert.equal((await t.confirm(owner, c.id)).status, 'done');
    await t.api.post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(409);
  });
  test('set_customer_phone', async () => {
    await t.run(owner, 'Add a new customer, Bilal');
    assert.equal((await t.run(owner, 'Bilal phone number is 0300-6666666')).status, 'done');
  });
  test('add_stock, create_invoice, record_payment, apply_discount', async () => {
    await t.run(owner, 'Add 50 packets of tea at Rs. 400 each');
    await t.run(owner, 'Send an invoice of Rs. 5,000 to Mr. Ahmed for the sewing machine he bought');
    let [inv] = (await t.api.get('/api/owner/invoices').set(owner.auth)).body;
    assert.deepEqual([inv.number, inv.total, inv.status, inv.customer], [1, 5000, 'unpaid', 'Ahmed']);
    await t.run(owner, 'Mr. Ahmed has paid Rs. 2,000 today');
    await t.run(owner, 'Give Mr. Ahmed Rs. 500 off his last bill');
    [inv] = (await t.api.get('/api/owner/invoices').set(owner.auth)).body;
    assert.deepEqual([inv.total, inv.paid, inv.status], [4500, 2000, 'partly_paid']);
  });
  test('overpayment fails and changes nothing', async () => {
    const r = await t.run(owner, 'Mr. Ahmed has paid Rs. 999,999 today');
    assert.equal(r.status, 'failed');
    assert.match(r.message, /only owes/);
  });
  test('send_reminder and all the questions', async () => {
    assert.equal((await t.run(owner, 'Remind Mr. Ahmed about his pending payment')).status, 'done');
    for (const [q, re] of [
      ['How much did I sell today?', /sales Rs\. 4,500/], ['Who still owes me money?', /Ahmed: Rs\. 2,500/],
      ['Who is my best customer this month?', /Ahmed/], ['How much does Ahmed owe', /2,500/], ['Show stock of tea', /tea: 50/],
    ]) assert.match((await t.run(owner, q)).results[0], re, q);
  });
  test('several actions are all-or-nothing', async () => {
    const before = (await t.api.get('/api/owner/products').set(owner.auth)).body.length;
    const r = await t.run(owner, 'Add 5 boxes of sugar, and remind Mr. Bilal about payment');
    assert.equal(r.status, 'failed'); // Bilal owes nothing, so the sugar is rolled back too
    assert.equal((await t.api.get('/api/owner/products').set(owner.auth)).body.length, before);
  });
});

describe('open-ended speech', () => {
  test('unsupported requests are answered honestly', async () => {
    const c = await t.say(owner, 'Book me a flight to Karachi');
    assert.equal(c.status, 'unsupported');
    assert.match(c.message, /cannot do this yet/);
  });
  test('unknown customer asks to add', async () => {
    let c = await t.say(owner, 'Send an invoice of Rs. 100 to Zain for thread');
    assert.equal(c.status, 'needs_choice');
    c = (await t.api.post(`/api/owner/commands/${c.id}/choose`).set(owner.auth).send({ index: 0, customerId: 'new' }).expect(200)).body;
    assert.equal(c.status, 'ready');
    assert.equal((await t.confirm(owner, c.id)).status, 'done');
  });
  test('two customers with the same name asks which one', async () => {
    await t.run(owner, 'Add a new customer, Ahmed, phone number 0300-7777777');
    const c = await t.say(owner, 'Remind Mr. Ahmed about his pending payment');
    assert.equal(c.status, 'needs_choice');
    assert.equal(c.actions[0].choices.length, 2);
    await t.api.post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(409);
  });
  test('a correction replaces the earlier command', async () => {
    const first = await t.say(owner, 'Send an invoice of Rs. 5000 to Bilal for cloth');
    const second = await t.say(owner, 'No, make it 6,000', first.id);
    assert.equal(second.actions[0].params.items[0].price, 6000);
    await t.api.post(`/api/owner/commands/${first.id}/confirm`).set(owner.auth).expect(409);
  });
  test('pending actions expire', async () => {
    const c = await t.say(owner, 'Add 1 box of chalk');
    const { tenantId } = verifyAccess(owner.accessToken);
    await runAsTenant(tenantId, () => Command.updateOne({ _id: c.id }, { expiresAt: new Date(0) }));
    await t.api.post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(409);
  });
});

describe('events, cache, real time, uploads', () => {
  test('a redelivered confirm event runs only once', async () => {
    const done = await t.run(owner, 'Add 10 packets of salt');
    const { tenantId } = verifyAccess(owner.accessToken);
    const original = t.bus.log.find((m) => m.topic === TOPICS.confirmed && m.event.data.commandId === done.id).event;
    await runAsTenant(tenantId, () => Command.updateOne({ _id: done.id }, { status: 'confirmed' }));
    await t.bus.publish(TOPICS.confirmed, original);
    await t.bus.idle();
    const salt = (await t.api.get('/api/owner/products').set(owner.auth)).body.find((p) => p.name === 'salt');
    assert.equal(salt.qty, 10);
    assert.ok(await ProcessedEvent.exists({ key: `executor:${original.eventId}` }));
  });
  test('a poison event goes to the dead-letter topic', async () => {
    await t.bus.publish(TOPICS.confirmed, envelope('command.confirmed', 'a'.repeat(24), { commandId: 'bad' }));
    await t.bus.idle();
    assert.ok(t.bus.log.some((m) => m.topic === TOPICS.dead));
  });
  test('Kafka down: only voice fails', async () => {
    t.bus.down = true;
    await t.api.post('/api/owner/commands/text').set(owner.auth).send({ text: 'who owes me' }).expect(503);
    await t.api.get('/api/owner/invoices').set(owner.auth).expect(200);
    t.bus.down = false;
  });
  test('dashboard is cached and invalidated by events', async () => {
    const get = () => t.api.get('/api/owner/dashboard').set(owner.auth).expect(200);
    await t.cache.redis.flushdb();
    assert.equal((await get()).headers['x-cache'], 'MISS');
    assert.equal((await get()).headers['x-cache'], 'HIT');
    await t.run(owner, 'Send an invoice of Rs. 100 to Bilal for thread');
    assert.equal((await get()).headers['x-cache'], 'MISS');
  });
  test('customer sees own invoices and gets live notifications', async () => {
    const customer = await t.login('03005555555', 'customer');
    const socket = ioc(`http://localhost:${t.server.address().port}`, { auth: { token: customer.accessToken }, transports: ['websocket'] });
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
    const got = new Promise((resolve) => socket.once('notification', resolve));
    const c = await t.say(owner, 'Remind Mr. Ahmed about his pending payment');
    const first = c.actions[0].choices.find((x) => x.last4 === '5555');
    await t.api.post(`/api/owner/commands/${c.id}/choose`).set(owner.auth).send({ index: 0, customerId: first.id }).expect(200);
    await t.confirm(owner, c.id);
    assert.equal((await got).type, 'reminder.sent');
    socket.close();
    const o = (await t.api.get('/api/customer/overview').set(customer.auth).expect(200)).body;
    assert.equal(o.length, 1);
    assert.equal(o[0].invoices.length, 1);
    assert.ok(o[0].notifications.length >= 3);
  });
  test('audio upload is checked, processed and deleted', async () => {
    await t.api.post('/api/owner/commands').set(owner.auth).attach('audio', Buffer.from('not audio at all'), 'a.webm').expect(400);
    await t.api.post('/api/owner/commands').set(owner.auth).attach('audio', Buffer.alloc(3 * 1024 * 1024), 'a.webm').expect(413);
    const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(100)]);
    const r = await t.api.post('/api/owner/commands').set(owner.auth).field('mockText', 'who owes me').attach('audio', wav, 'a.wav').expect(202);
    await t.bus.idle();
    const c = (await t.api.get(`/api/owner/commands/${r.body.id}`).set(owner.auth)).body;
    assert.equal(c.actions[0].intent, 'who_owes');
    const fs = await import('node:fs/promises');
    const { config } = await import('../src/config.js');
    assert.deepEqual(await fs.readdir(config.uploadDir), []);
  });
});
