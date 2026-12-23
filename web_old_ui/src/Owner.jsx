import React, { useCallback, useEffect, useState } from 'react';
import { api, connectSocket, logout } from './api';
import { LANGUAGES, t } from './i18n';
import MicButton from './MicButton';
import { describe, message, p as phrase } from './phrases';

const Parts = ({ parts }) => <div className="parts">{parts.map((x, i) => <bdi key={i}>{x}</bdi>)}</div>;

const ICON = { listening: '👂', understanding: '🧠', ready: '❓', needs_info: '➕', needs_choice: '👥', unsupported: '🚫', unclear: '🔇', confirmed: '⏳', done: '✅', failed: '❌', cancelled: '✖️', expired: '⌛', superseded: '♻️' };
const LABEL = { listening: 'listening', understanding: 'thinking', confirmed: 'thinking', ready: 'ready', done: 'done', failed: 'failed', cancelled: 'cancelled' };
const sample = 'Send an invoice of Rs. 5,000 to Mr. Ahmed for the sewing machine he bought';

export default function Owner() {
  const [me, setMe] = useState(null);
  const [commands, setCommands] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [parentId, setParentId] = useState(null);
  const [mockText, setMockText] = useState(sample);

  // The technical (English) message goes to the console only.
  const fail = (e) => { console.warn(e); setError(e.status === 503 ? 'unavailable' : 'error'); };
  const load = useCallback(() => Promise.all([
    api('/owner/commands').then(setCommands), api('/owner/dashboard').then(setSummary),
  ]).catch(fail), []);

  useEffect(() => {
    api('/owner/me').then(setMe).catch(fail);
    load();
    const socket = connectSocket();
    socket.on('command', load);
    socket.on('connect', load);
    const poll = setInterval(load, 10000); // safety net if the socket is down
    return () => { socket.close(); clearInterval(poll); };
  }, [load]);

  if (!me) return <main className="card">⏳ {error && '⚠️'}</main>;
  const lang = me.lang;

  async function send(blob) {
    setError('');
    const form = new FormData();
    form.set('audio', blob, 'voice.webm');
    if (parentId) form.set('parentId', parentId);
    if (me.mode === 'mock') form.set('mockText', mockText);
    try {
      if (!me.name) {
        const r = await api('/owner/me/name', { method: 'POST', form });
        return setMe({ ...me, name: r.name });
      }
      await api('/owner/commands', { method: 'POST', form });
      setParentId(null);
      await load();
    } catch (e) { fail(e); }
  }

  // Onboarding: language first, then the business name (spoken).
  if (!lang) {
    return (
      <main className="card">
        <h1>🌐</h1>
        {LANGUAGES.map(([code, label]) => (
          <button key={code} className="big" data-testid={`lang-${code}`}
            onClick={() => api('/owner/me/language', { method: 'PUT', body: { lang: code } }).then(() => setMe({ ...me, lang: code })).catch(fail)}>{label}</button>
        ))}
      </main>
    );
  }

  const act = (id, what, body) => api(`/owner/commands/${id}/${what}`, { method: 'POST', body }).then(load).catch((e) => { fail(e); load(); });
  const current = commands.find((c) => ['listening', 'understanding', 'ready', 'needs_info', 'needs_choice', 'unsupported', 'unclear'].includes(c.status));
  const latest = commands[0];
  const card = current && current.id === latest?.id ? current : latest;

  return (
    <main>
      <header>
        <strong>🏪 {me.name || ''}</strong>
        <button onClick={logout}>🚪 {t(lang, 'logout')}</button>
      </header>

      {me.name && summary && (
        <section className="stats">
          <div>📈<b dir="ltr">{summary.sales.toLocaleString()}</b><small>{t(lang, 'sales')}</small></div>
          <div>💵<b dir="ltr">{summary.received.toLocaleString()}</b><small>{t(lang, 'received')}</small></div>
          <div>📒<b dir="ltr">{summary.pending.toLocaleString()}</b><small>{t(lang, 'pending')}</small></div>
        </section>
      )}

      {!me.name && <h2>🗣️ {t(lang, 'name')}</h2>}

      {card && me.name && (
        <section className={`card ${card.status}`} data-testid="current" data-status={card.status}>
          <div className="huge">{ICON[card.status]}</div>
          {LABEL[card.status] && <p>{t(lang, LABEL[card.status])}</p>}
          {card.transcript && <blockquote dir="auto">“{card.transcript}”</blockquote>}
          {card.status !== 'done' && card.actions?.map((a, i) => (
            <div key={i} className="action">
              <span className="huge">{a.icon}</span>
              <Parts parts={describe(lang, a.intent, a.params)} />
              {a.choices && card.status === 'needs_choice' && (
                <div className="row">
                  {a.choices.map((c) => <button key={c.id} onClick={() => act(card.id, 'choose', { index: i, customerId: c.id })}>👤 {c.name} <bdi dir="ltr">…{c.last4}</bdi></button>)}
                  <button data-testid="new-customer" onClick={() => act(card.id, 'choose', { index: i, customerId: 'new' })}>➕ {t(lang, 'new')}</button>
                </div>
              )}
            </div>
          ))}
          {card.data?.map((d, i) => d.code && <div key={i} className="result"><Parts parts={describe(lang, d.code, d.vals)} /></div>)}
          {card.messageCode && !card.data?.length && <p>{message(lang, card)}</p>}
          {card.status === 'ready' && (
            <div className="row"><button className="big yes" data-testid="confirm" onClick={() => act(card.id, 'confirm')}>✔️ {t(lang, 'yes')}</button></div>
          )}
          {['ready', 'needs_choice', 'needs_info'].includes(card.status) && (
            <div className="row">
              <button className="big no" data-testid="cancel" onClick={() => act(card.id, 'cancel')}>✖️ {t(lang, 'no')}</button>
              <button className={parentId ? 'sel' : ''} onClick={() => setParentId(parentId ? null : card.id)}>✏️ {t(lang, 'fix')}</button>
            </div>
          )}
          {card.status === 'unclear' && <p>🔁 {t(lang, 'again')}</p>}
        </section>
      )}

      {error && <p className="error" onClick={() => setError('')}>⚠️ {phrase(lang, error)}</p>}

      {me.mode === 'mock' && (
        <label className="dev" dir="ltr">Developer mock mode: the microphone sends this sentence
          <textarea data-testid="mock-text" value={mockText} onChange={(e) => setMockText(e.target.value)} />
        </label>
      )}
      <MicButton lang={lang} onAudio={send} onError={() => setError('error')} />

      {me.name && (
        <section>
          <h3>🕘 {t(lang, 'history')}</h3>
          <ul>
            {commands.map((c) => <li key={c.id}><span>{ICON[c.status]}</span><bdi dir="auto">{c.data?.map((d) => describe(lang, d.code, d.vals).join(' ')).join(' · ') || c.transcript || message(lang, c)}</bdi></li>)}
          </ul>
        </section>
      )}
    </main>
  );
}
