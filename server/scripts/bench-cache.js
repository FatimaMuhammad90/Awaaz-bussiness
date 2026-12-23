// Redis hit vs miss timing. Usage: TOKEN=<owner access token> npm run bench
const base = process.env.API || 'http://localhost:4000';
const headers = { authorization: `Bearer ${process.env.TOKEN}` };
const times = { HIT: [], MISS: [] };
for (let i = 0; i < 50; i++) {
  const res = await fetch(`${base}/api/owner/dashboard`, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} (is TOKEN a valid owner access token?)`);
  times[res.headers.get('x-cache')].push(Number(res.headers.get('server-timing').split('dur=')[1]));
}
// Misses happen naturally when the key expires or an event invalidates it. To force some:
// docker compose exec redis redis-cli FLUSHALL, then run again.
for (const [k, v] of Object.entries(times)) {
  console.log(k, v.length ? `n=${v.length} avg=${(v.reduce((a, b) => a + b) / v.length).toFixed(2)}ms` : 'n=0');
}
