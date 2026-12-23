import test from 'node:test';
import assert from 'node:assert/strict';
import { validateInterpretation } from '../src/nlu/validate.js';
import { mockInterpret } from '../src/nlu/mock.js';
import { normalizePhone } from '../src/lib/phone.js';
import { mask } from '../src/lib/logger.js';
import { Customer } from '../src/db/models.js';

test('phone numbers are normalised', () => {
  for (const p of ['0300-1234567', '+92 300 1234567', '923001234567', '3001234567']) assert.equal(normalizePhone(p), '+923001234567');
  assert.equal(normalizePhone('12345'), null);
});

test('logs mask phone numbers', () => assert.equal(mask('call +92 300 1234567 now'), 'call ***567 now'));

test('unknown intents never pass validation', () => {
  const r = validateInterpretation({ actions: [{ intent: 'delete_database', params: {} }] });
  assert.equal(r.status, 'unsupported');
  assert.equal(r.actions.length, 0);
  assert.equal(validateInterpretation({ actions: [{ intent: '__proto__', params: {} }] }).status, 'unsupported');
  assert.equal(validateInterpretation('rm -rf').status, 'unsupported');
});

test('missing amount asks instead of guessing', () => {
  const r = validateInterpretation({ actions: [{ intent: 'record_payment', params: { customer: 'Ahmed', amount: null } }] });
  assert.equal(r.status, 'needs_info');
  assert.match(r.message, /amount/);
});

test('extra fields and negative amounts are rejected', () => {
  for (const params of [{ customer: 'A', amount: -5 }, { customer: 'A', amount: 5, tenantId: 'x' }]) {
    assert.notEqual(validateInterpretation({ actions: [{ intent: 'record_payment', params }] }).status, 'ready');
  }
});

test('mock parser handles the examples in the project description', () => {
  const intent = (t) => mockInterpret(t).actions.map((a) => a.intent);
  assert.deepEqual(intent('Send an invoice of Rs. 5,000 to Mr. Ahmed for the product he bought.'), ['create_invoice']);
  assert.deepEqual(intent('Mr. Ahmed has paid Rs. 2,000 today.'), ['record_payment']);
  assert.deepEqual(intent('Add 50 packets of tea at Rs. 400 each.'), ['add_stock']);
  assert.deepEqual(intent('Remind Mr. Bilal about his pending payment.'), ['send_reminder']);
  assert.deepEqual(intent('How much did I sell today? Who still owes me money?'), ['sales_today', 'who_owes']);
  assert.deepEqual(intent('Add a new customer, Sana, phone number 0300-1234567.'), ['create_customer']);
  assert.deepEqual(intent('Give Mr. Ahmed Rs. 500 off his last bill, and tell me who my best customer is this month.'), ['apply_discount', 'best_customer']);
});

test('tenant plugin fails closed without a tenant', async () => {
  await assert.rejects(() => Customer.find().exec(), /Tenant context missing/);
  await assert.rejects(() => Customer.aggregate([]).exec(), /Tenant context missing/);
  await assert.rejects(() => new Customer({ name: 'x', nameKey: 'x' }).validate(), /Tenant context missing/);
});
