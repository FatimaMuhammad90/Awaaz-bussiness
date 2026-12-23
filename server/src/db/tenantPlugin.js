import mongoose from 'mongoose';
import { getContext } from '../lib/context.js';

/**
 * The ONE place where tenant isolation is enforced. It fails closed:
 * without a tenant in the context, every query, save and aggregate throws.
 */
export function requireTenant() {
  const { tenantId } = getContext();
  if (!tenantId) throw new Error('Tenant context missing: refusing to access tenant data');
  return new mongoose.Types.ObjectId(tenantId);
}

const QUERIES = ['find', 'findOne', 'countDocuments', 'distinct', 'updateOne', 'updateMany',
  'deleteOne', 'deleteMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'replaceOne'];

export function tenantPlugin(schema) {
  schema.add({ tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true } });

  schema.pre(QUERIES, { query: true, document: false }, function () {
    const tenantId = requireTenant();
    const update = this.getUpdate?.();
    if (update) {
      for (const part of [update, update.$set, update.$unset, update.$rename]) {
        if (part && 'tenantId' in part) throw new Error('tenantId cannot be changed');
      }
    }
    this.where({ tenantId }); // overrides any tenantId supplied by the caller
  });
  // These would skip the hook above, so they are blocked outright.
  schema.pre(['estimatedDocumentCount'], () => { throw new Error('Not allowed on tenant data'); });
  schema.pre('aggregate', function () {
    this.pipeline().unshift({ $match: { tenantId: requireTenant() } });
  });
  schema.pre('validate', function () {
    const tenantId = requireTenant();
    if (this.tenantId && !this.tenantId.equals(tenantId)) throw new Error('Cross-tenant write refused');
    this.tenantId = tenantId;
  });
  schema.pre('insertMany', function (next, docs) {
    const tenantId = requireTenant();
    for (const d of [].concat(docs)) d.tenantId = tenantId;
    next();
  });
}
