import { AsyncLocalStorage } from 'node:async_hooks';

const als = new AsyncLocalStorage();

export const getContext = () => als.getStore() || {};
export const runWithContext = (ctx, fn) => als.run({ ...getContext(), ...ctx }, fn);
/** Run a function inside one tenant. Queries are awaited inside so the context is kept. */
export const runAsTenant = (tenantId, fn) => runWithContext({ tenantId: String(tenantId) }, async () => await fn());
