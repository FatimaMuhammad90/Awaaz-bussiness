/**
 * Chooses who does the AI work.
 *   mock  -> no AI (testing)
 *   real  -> speech: Groq API for API_LANGS, model service (Colab or local) for the rest
 *            understanding: Groq if a key is set, otherwise the local model service
 */
import fs from 'node:fs/promises';
import { config } from '../config.js';
import { catalogueForModel } from '../actions/catalogue.js';
import { mockInterpret } from './mock.js';
import { groqTranscribe, groqTranslate, groqUnderstand, WHISPER_LANG } from './groq.js';
import { getContext } from '../lib/context.js';

export const MOCK_DEFAULT = 'Send an invoice of Rs. 5,000 to Mr. Ahmed for the sewing machine he bought';

export const usesApi = (lang) => Boolean(config.groqApiKey) && config.apiLangs.includes(lang) && lang in WHISPER_LANG;

async function service(path, form) {
  const res = await fetch(`${config.aiUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST', body: form,
    headers: { 'x-request-id': getContext().requestId || '', 'x-ai-token': config.aiToken },
    signal: AbortSignal.timeout(config.aiTimeoutMs),
  });
  if (!res.ok) throw new Error(`AI service error ${res.status}`);
  return res.json();
}

function audioForm(audio, lang) {
  const form = new FormData();
  form.set('audio', new Blob([audio]), 'audio');
  form.set('lang', lang);
  return form;
}

async function understand(english, previous) {
  if (config.groqApiKey) return groqUnderstand(english, catalogueForModel(), previous);
  const form = new FormData();
  form.set('english', english);
  form.set('catalogue', JSON.stringify(catalogueForModel()));
  form.set('previous', JSON.stringify(previous));
  return (await service('/understand', form)).interpretation;
}

export async function transcribe({ audioPath, lang, mockText }) {
  if (config.aiMode === 'mock') return { transcript: mockText || 'Riaz Store', clear: true };
  const audio = await fs.readFile(audioPath);
  return usesApi(lang) ? groqTranscribe(audio, lang) : service('/transcribe', audioForm(audio, lang));
}

/** Audio (or injected English text) -> { transcript, english, clear, interpretation } */
export async function interpret({ audioPath, lang, text, previousActions = [] }) {
  if (config.aiMode === 'mock') {
    const english = text || MOCK_DEFAULT;
    return { transcript: english, english, clear: english.trim().length > 2, interpretation: mockInterpret(english, previousActions) };
  }
  // Stage 1 and 2: speech to text, then translation to English.
  let transcript = text || '';
  let english = text || '';
  if (audioPath) {
    const audio = await fs.readFile(audioPath);
    if (usesApi(lang)) {
      const heard = await groqTranscribe(audio, lang);
      transcript = heard.transcript;
      if (!heard.clear) return { transcript, english: '', clear: false };
      english = await groqTranslate(heard.source || transcript);
    } else {
      const heard = await service('/speech', audioForm(audio, lang));
      transcript = heard.transcript;
      if (!heard.clear) return { transcript, english: '', clear: false };
      // The model service may only transcribe (low memory); then Groq translates.
      english = heard.english || await groqTranslate(transcript);
    }
  }
  // Stage 3: understanding. Stage 4 (schema validation) happens in the caller.
  return { transcript, english, clear: Boolean(english), interpretation: english ? await understand(english, previousActions) : null };
}
