// The API route, tested against a local stand-in for the API and the model service (no internet, no key).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const seen = [];
const fake = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('latin1');
    seen.push({ url: req.url, headers: req.headers, body });
    let out;
    if (req.url === '/audio/transcriptions') out = { text: 'transcript', segments: [{ no_speech_prob: 0.01, avg_logprob: -0.2 }] };
    else if (req.url === '/chat/completions') {
      const json = body.includes('json_object');
      out = { choices: [{ message: { content: json ? '{"actions":[{"intent":"who_owes","params":{}}],"unsupported":[]}' : 'Who owes me money' } }] };
    } else out = { transcript: 'balochi text', english: 'Who owes me money', clear: true };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
  });
});
await new Promise((r) => fake.listen(0, r));
const url = `http://127.0.0.1:${fake.address().port}`;
Object.assign(process.env, { AI_MODE: 'real', GROQ_API_KEY: 'test-key', GROQ_URL: url, AI_URL: url, AI_TOKEN: 'secret-token' });
const { interpret } = await import('../src/nlu/ai.js');
const { isClear, extensionOf } = await import('../src/nlu/groq.js');

const audioPath = path.join(os.tmpdir(), `awaaz-${process.pid}.wav`);
await fs.writeFile(audioPath, 'RIFF0000WAVE....');
test.after(async () => { fake.close(); await fs.rm(audioPath, { force: true }); });

test('Urdu goes to the API with the right language code', async () => {
  seen.length = 0;
  const r = await interpret({ audioPath, lang: 'urd' });
  assert.equal(r.interpretation.actions[0].intent, 'who_owes');
  assert.deepEqual(seen.map((s) => s.url), ['/audio/transcriptions', '/chat/completions', '/chat/completions']);
  assert.match(seen[0].body, /filename="voice\.wav"/);
  assert.match(seen[0].body, /name="language"\r\n\r\nur\r\n/);
});

test('Balochi goes to the model service with the token, understanding stays on the API', async () => {
  seen.length = 0;
  await interpret({ audioPath, lang: 'bal' });
  assert.deepEqual(seen.map((s) => s.url), ['/speech', '/chat/completions']);
  assert.equal(seen[0].headers['x-ai-token'], 'secret-token');
  assert.equal(seen[0].headers.authorization, undefined); // the API key never goes to Colab
});

test('unclear audio and file types are detected', () => {
  assert.equal(isClear({ text: 'hello there', segments: [{ no_speech_prob: 0.9, avg_logprob: -0.3 }] }), false);
  assert.equal(isClear({ text: 'hello there', segments: [{ no_speech_prob: 0.1, avg_logprob: -2 }] }), false);
  assert.equal(extensionOf(Buffer.from('OggS00000000')), 'ogg');
});
