/** Free-tier API route: Whisper for speech, an open-weight LLM for translation and understanding. */
import { config } from '../config.js';
import { SHAHMUKHI_PROMPT, TRANSLATE_PROMPT, UNDERSTAND_PROMPT } from './prompt.js';

// Whisper has no Balochi or Saraiki, so those stay on the model service.
export const WHISPER_LANG = { urd: 'ur', pnb: 'pa', pus: 'ps', snd: 'sd' };

async function call(path, options) {
  if (!config.groqApiKey) throw new Error('GROQ_API_KEY is not set');
  const res = await fetch(`${config.groqUrl}${path}`, {
    ...options,
    headers: { authorization: `Bearer ${config.groqApiKey}`, ...options.headers },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`Speech API error ${res.status}`); // retried, then dead-lettered
  return res.json();
}

/** The API needs a file name whose extension matches the real format. */
export function extensionOf(b) {
  const s = b.toString('latin1', 0, 12);
  if (s.startsWith('OggS')) return 'ogg';
  if (s.startsWith('RIFF')) return 'wav';
  if (s.slice(4, 8) === 'ftyp') return 'm4a';
  if (s.startsWith('ID3') || b[0] === 0xff) return 'mp3';
  return 'webm';
}

// On silence or noise Whisper often invents one of these words ("music", "thank you", "subscribe").
const PHANTOMS = new Set(['موسیقی', 'میوزک', 'music', 'شکریہ', 'thank you', 'thanks for watching', 'you', 'سبسکرائب', 'subscribe', 'مننه']);

/** True when the whole transcript is only such a word. Arabic and Urdu forms of yeh/kaf are treated alike. */
export function isPhantom(text) {
  const words = String(text).toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[^\p{L}\p{M}\s]/gu, ' ').trim().split(/\s+/);
  const joined = words.join(' ');
  return PHANTOMS.has(joined) || words.every((w) => PHANTOMS.has(w));
}

/** Low confidence = Whisper thinks it is silence, or its average log probability is poor. */
export function isClear(result) {
  const text = (result.text || '').trim();
  const segments = result.segments || [];
  if (text.length < 3 || isPhantom(text)) return false;
  if (!segments.length) return true;
  const avg = (k) => segments.reduce((sum, s) => sum + (s[k] ?? 0), 0) / segments.length;
  return !(avg('no_speech_prob') > 0.6 || avg('avg_logprob') < -1.2);
}

export async function groqTranscribe(audio, lang) {
  const form = new FormData();
  form.set('file', new Blob([audio]), `voice.${extensionOf(audio)}`);
  form.set('model', config.groqSttModel);
  form.set('language', WHISPER_LANG[lang]);
  form.set('response_format', 'verbose_json');
  form.set('temperature', '0');
  const result = await call('/audio/transcriptions', { method: 'POST', body: form });
  const text = (result.text || '').trim();
  const clear = isClear(result);
  // Whisper writes Punjabi in Gurmukhi (Indian script). Show it in Shahmukhi; keep the original for translation.
  if (lang === 'pnb' && clear && /[\u0A00-\u0A7F]/.test(text)) {
    const shahmukhi = await chat(SHAHMUKHI_PROMPT, text, false).catch(() => '');
    return { transcript: shahmukhi || text, source: text, clear };
  }
  return { transcript: text, clear };
}

async function chat(system, user, json) {
  const result = await call('/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: config.groqLlmModel, temperature: 0,
      ...(json && { response_format: { type: 'json_object' } }),
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  return (result.choices?.[0]?.message?.content || '').trim();
}

export const groqTranslate = (text) => chat(TRANSLATE_PROMPT, text, false);

export async function groqUnderstand(english, catalogue, previous) {
  const out = await chat(UNDERSTAND_PROMPT + JSON.stringify(catalogue),
    `PREVIOUS ACTIONS: ${JSON.stringify(previous)}\nREQUEST: ${english}`, true);
  try { return JSON.parse(out); } catch { return null; } // validation treats null as "say it again"
}
