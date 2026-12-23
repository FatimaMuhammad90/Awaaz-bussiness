// Next.js writes small inline <script> blocks into each page. Our Content-Security-Policy
// (default-src 'self') blocks inline scripts, so after the build each block is moved into its own file.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const out = 'out';
const dir = path.join(out, '_next', 'static', 'inline');
fs.mkdirSync(dir, { recursive: true });

for (const name of fs.readdirSync(out, { recursive: true }).filter((f) => f.endsWith('.html'))) {
  const file = path.join(out, name);
  const html = fs.readFileSync(file, 'utf8').replace(/<script([^>]*)>([\s\S]*?)<\/script>/g, (tag, attrs, code) => {
    if (!code.trim() || /\ssrc=|type="application\//.test(attrs)) return tag;
    const hash = createHash('sha256').update(code).digest('hex').slice(0, 16);
    fs.writeFileSync(path.join(dir, `${hash}.js`), code);
    return `<script${attrs} src="/_next/static/inline/${hash}.js"></script>`;
  });
  fs.writeFileSync(file, html);
}
