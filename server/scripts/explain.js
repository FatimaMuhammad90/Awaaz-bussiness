// EXPLAIN evidence for the main queries. Run: npm run explain
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { connectDb, Invoice, Customer, Command, Business } from '../src/db/models.js';
import { runAsTenant } from '../src/lib/context.js';

await connectDb(config.mongoUrl);
const b = await Business.findOne().lean();
const tenantId = b?._id || new mongoose.Types.ObjectId();
await runAsTenant(tenantId, async () => {
  const queries = {
    'invoice list': Invoice.find().sort({ date: -1 }).limit(50),
    'customer invoices': Invoice.find({ customerId: tenantId }).sort({ date: -1 }),
    'customer by name': Customer.find({ nameKey: 'ahmed' }),
    'command history': Command.find().sort({ createdAt: -1 }).limit(20),
  };
  const stages = (p) => (p ? [p.stage + (p.indexName ? `(${p.indexName})` : ''), ...stages(p.inputStage)] : []);
  for (const [name, q] of Object.entries(queries)) {
    const e = await q.explain('executionStats');
    const plan = e.queryPlanner.winningPlan.queryPlan || e.queryPlanner.winningPlan;
    console.log(`${name.padEnd(20)} ${stages(plan).join(' <- ')}  keys=${e.executionStats.totalKeysExamined} docs=${e.executionStats.totalDocsExamined} returned=${e.executionStats.nReturned}`);
  }
});
await mongoose.disconnect();
