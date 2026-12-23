/**
 * Small rule-based English parser used when AI_MODE=mock (no GPU, no internet).
 * It exists for testing the rest of the system; the real understanding is done by the LLM.
 */
const num = (s) => Number(String(s).replace(/,/g, ''));
const NAME = "(?:mr\\.?\\s+|mrs\\.?\\s+|ms\\.?\\s+)?([a-z][a-z']*)";
const RS = '(?:rs\\.?|rupees|pkr)?\\s*([\\d,]+)\\s*(?:rupees)?';

function one(clause, prev) {
  const t = clause.trim().replace(/[.?!]+$/, '');
  const m = (re) => t.match(new RegExp(re, 'i'));
  let r;
  if ((r = m(`^(?:no,?\\s*)?(?:make it|change it to)\\s+${RS}`)) && prev?.length) {
    const last = structuredClone(prev.at(-1));
    if (last.params.items) last.params.items[0].price = num(r[1]) / (last.params.items[0].qty || 1);
    else last.params.amount = num(r[1]);
    return last;
  }
  if ((r = m(`add (?:a )?(?:new )?customer,?\\s+${NAME}(?:,?\\s*(?:phone )?(?:number )?([+\\d][\\d -]{8,}))?`))) {
    return { intent: 'create_customer', params: { name: r[1], ...(r[2] && { phone: r[2].trim() }) } };
  }
  if ((r = m(`(?:set )?${NAME}(?:'s)? (?:phone )?number (?:is|to) ([+\\d][\\d -]{8,})`))) {
    return { intent: 'set_customer_phone', params: { customer: r[1].replace(/'s$/, ''), phone: r[2].trim() } };
  }
  if (/invoice|bill to/i.test(t) && !/off|discount/i.test(t)) {
    const who = m(`to ${NAME}`);
    const amt = m('(?:of|for)?\\s*(?:rs\\.?|rupees|pkr)\\s*([\\d,]+)') || m('invoice of ([\\d,]+)');
    const item = m('for (?:the |a |an )?((?!rs)[a-z][a-z ]*?)(?: (?:he|she|they) bought)?$');
    return { intent: 'create_invoice', params: {
      ...(who && { customer: who[1] }),
      items: [{ name: item?.[1] || 'item', qty: 1, ...(amt && { price: num(amt[1]) }) }],
    } };
  }
  if ((r = m(`${NAME} (?:has )?paid ${RS}`))) return { intent: 'record_payment', params: { customer: r[1], amount: num(r[2]) } };
  if ((r = m(`add ([\\d,]+) (?:packets?|pieces?|units?|boxes|bags?)?\\s*(?:of )?([a-z ]+?)(?: at ${RS}(?: each)?)?$`))) {
    return { intent: 'add_stock', params: { qty: num(r[1]), name: r[2].trim(), ...(r[3] && { price: num(r[3]) }) } };
  }
  if ((r = m(`give ${NAME} ${RS} off`))) return { intent: 'apply_discount', params: { customer: r[1], amount: num(r[2]) } };
  if ((r = m(`remind ${NAME}`))) return { intent: 'send_reminder', params: { customer: r[1] } };
  if (/sell|sold|sales/i.test(t)) return { intent: 'sales_today', params: {} };
  if (/who (still )?owes/i.test(t)) return { intent: 'who_owes', params: {} };
  if (/best customer/i.test(t)) return { intent: 'best_customer', params: {} };
  if ((r = m(`how much does ${NAME} owe`))) return { intent: 'customer_balance', params: { customer: r[1] } };
  if ((r = m('stock(?: of ([a-z ]+))?'))) return { intent: 'stock_check', params: r[1] ? { name: r[1].trim() } : {} };
  return null;
}

export function mockInterpret(english, previousActions = []) {
  const clauses = english.split(/(?:,\s*and\s+|\s+and\s+(?=tell|remind|add|give|send|who|how)|(?<!\b(?:mr|mrs|ms|rs))[.?;]\s+(?=[A-Za-z]))/i).filter(Boolean);
  const actions = [];
  const unsupported = [];
  for (const c of clauses) {
    const a = one(c, previousActions);
    if (a) actions.push(a); else unsupported.push(c.slice(0, 300));
  }
  return { actions: actions.slice(0, 5), unsupported: unsupported.slice(0, 5) };
}
