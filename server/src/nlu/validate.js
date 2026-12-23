import { z } from 'zod';
import { catalogue } from '../actions/catalogue.js';

/** Strict shape of anything the model (or mock parser) is allowed to return. */
export const interpretationSchema = z.strictObject({
  actions: z.array(z.strictObject({ intent: z.string(), params: z.record(z.string(), z.unknown()) })).max(5),
  unsupported: z.array(z.string().max(300)).max(5).default([]),
});

/**
 * Never trusts model output. Returns { status, actions, message }.
 * Status is one of ready | needs_info | unsupported.
 */
export function validateInterpretation(raw) {
  const parsed = interpretationSchema.safeParse(raw);
  if (!parsed.success) return { status: 'unsupported', actions: [], message: 'I did not understand. Please say it again.', messageCode: 'unclear', missing: [] };
  const { actions, unsupported } = parsed.data;
  const good = [];
  const missing = [];
  const unknown = [...unsupported];
  for (const a of actions) {
    if (!Object.hasOwn(catalogue, a.intent)) { unknown.push(a.intent); continue; }
    // Models often send null for details they did not hear: drop those keys.
    const params = JSON.parse(JSON.stringify(a.params, (k, v) => (v === null || v === '' ? undefined : v)));
    const r = catalogue[a.intent].schema.safeParse(params);
    if (r.success) good.push({ intent: a.intent, params: r.data });
    else {
      missing.push(...r.error.issues.map((i) => i.path.filter((p) => typeof p === 'string').join(' ') || i.message));
      good.push({ intent: a.intent, params });
    }
  }
  const cannot = unknown.length ? 'I cannot do this yet. ' : '';
  if (missing.length) {
    const list = [...new Set(missing)];
    return { status: 'needs_info', actions: good, message: `${cannot}Please tell me: ${list.join(', ')}`, messageCode: 'missing', missing: list };
  }
  if (!good.length) return { status: 'unsupported', actions: [], message: 'I cannot do this yet.', messageCode: 'unsupported', missing: [] };
  return { status: 'ready', actions: good, message: cannot.trim(), messageCode: cannot ? 'unsupported' : '', missing: [] };
}
