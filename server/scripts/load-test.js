// Load test of the dashboard. Set RATE_LIMIT_MAX high on the API first. TOKEN=<token> npm run load
import autocannon from 'autocannon';
const result = await autocannon({
  url: `${process.env.API || 'http://localhost:4000'}/api/owner/dashboard`,
  connections: 20, duration: 20, headers: { authorization: `Bearer ${process.env.TOKEN}` },
});
console.log(autocannon.printResult(result));
