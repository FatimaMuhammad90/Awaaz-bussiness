'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, connectSocket, logout } from '../lib/api';
import { LANGUAGES, t } from '../lib/i18n';
import MicButton from './MicButton';
import { describe, message } from '../lib/phrases';
import { Avatar, Empty, Icon, LanguageBar, money, useLanguage, when } from './ui';

const WORKING = ['listening', 'understanding', 'confirmed'];
const OPEN = ['ready', 'needs_choice', 'needs_info'];
const TABS = [['chat', 'chat'], ['bills', 'bill'], ['customers', 'people'], ['stock', 'box']];
const sample = 'Send an invoice of Rs. 5,000 to Mr. Ahmed for the sewing machine he bought';

const Lines = ({ parts }) => (
  <div className="lines">{parts.map((x, i) => <bdi key={i} className={i === 0 ? 'head' : ''}>{x}</bdi>)}</div>
);

/** One command = the owner's voice message and the app's reply. */
function Exchange({ c, lang, current, busy, fixing, onAct, onFix }) {
  const id = (name) => (current ? name : undefined);
  return (
    <>
      <div className="msg out">
        {c.transcript ? <p dir="auto">{c.transcript}</p> : <p className="muted"><Icon name="mic" /> {t(lang, 'voice')}</p>}
        <time dir="ltr">{when(c.createdAt)}</time>
      </div>
      <div className={`msg in ${c.status}`} data-testid={id('current')} data-status={c.status}>
        <p className="status">{WORKING.includes(c.status) && <span className="spinner" />}{t(lang, c.status === 'needs_choice' && c.actions?.every((a) => !a.choices?.length) ? 'unknown_customer' : c.status)}</p>
        {c.status !== 'done' && c.actions?.map((a, i) => (
          <div key={i} className="action">
            <Lines parts={describe(lang, a.intent, a.params)} />
            {a.choices && c.status === 'needs_choice' && (
              <div className="choices">
                {a.choices.map((x) => (
                  <button type="button" key={x.id} disabled={busy} onClick={() => onAct(c.id, 'choose', { index: i, customerId: x.id })}>
                    <Avatar text={x.name} /><span>{x.name}</span><bdi dir="ltr" className="muted">{x.last4 && `…${x.last4}`}</bdi>
                  </button>
                ))}
                <button type="button" disabled={busy} data-testid={id('new-customer')} onClick={() => onAct(c.id, 'choose', { index: i, customerId: 'new' })}>
                  <Avatar text="+" /><span>{t(lang, a.choices.length ? 'new_customer' : 'add_and_continue')}</span>
                </button>
              </div>
            )}
          </div>
        ))}
        {c.data?.map((d, i) => d.code && <div key={i} className="action"><Lines parts={describe(lang, d.code, d.vals)} /></div>)}
        {c.messageCode && !c.data?.length && !['unclear', 'unsupported'].includes(c.status) && <p>{message(lang, c)}</p>}
        {OPEN.includes(c.status) && (
          <div className="buttons">
            {c.status === 'ready' && (
              <button type="button" className="primary" disabled={busy} data-testid={id('confirm')} onClick={() => onAct(c.id, 'confirm')}><Icon name="check" />{t(lang, 'yes')}</button>
            )}
            <button type="button" className={fixing ? 'sel' : ''} onClick={onFix}><Icon name="edit" />{t(lang, 'fix')}</button>
            <button type="button" className="danger" disabled={busy} data-testid={id('cancel')} onClick={() => onAct(c.id, 'cancel')}><Icon name="close" />{t(lang, 'no')}</button>
          </div>
        )}
      </div>
    </>
  );
}

function Records({ tab, lang, rows }) {
  if (!rows) return <Empty><span className="spinner" /></Empty>;
  if (!rows.length) return <Empty>{t(lang, 'empty')}</Empty>;
  return (
    <ul className="list">
      {rows.map((r) => {
        const key = r.id || r._id;
        if (tab === 'bills') {
          return (
            <li key={key}>
              <Avatar text={r.customer} />
              <div className="grow"><strong>{r.customer || '?'}</strong><small dir="auto">#{r.number} · {r.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</small><small dir="ltr">{when(r.date)}</small></div>
              <div className="end"><strong>{money(lang, r.total)}</strong><span className={`tag ${r.status}`}>{t(lang, r.status)}</span></div>
            </li>
          );
        }
        if (tab === 'customers') {
          return (
            <li key={key}><Avatar text={r.name} /><div className="grow"><strong>{r.name}</strong><small dir="ltr">{r.phone || ''}</small></div></li>
          );
        }
        return (
          <li key={key}><Avatar text={r.name} /><div className="grow"><strong>{r.name}</strong><small>{money(lang, r.price)}</small></div><strong className="end" dir="ltr">× {r.qty}</strong></li>
        );
      })}
    </ul>
  );
}

export default function Owner() {
  const [me, setMe] = useState(null);
  const [commands, setCommands] = useState([]);
  const [summary, setSummary] = useState(null);
  const [tab, setTab] = useState('chat');
  const [records, setRecords] = useState({});
  const [error, setError] = useState('');
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [fixId, setFixId] = useState(null);
  const [mockText, setMockText] = useState(sample);
  const language = useLanguage(me?.lang);
  const { lang } = language;
  const scroller = useRef(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  // Technical details go to the console; the screen shows a translated message.
  const fail = useCallback((e) => { console.warn(e); setError(e.status === 503 ? 'unavailable' : 'error'); }, []);
  const loadRecords = useCallback((name) => {
    if (name === 'chat') return Promise.resolve();
    const path = { bills: 'invoices', customers: 'customers', stock: 'products' }[name];
    return api(`/owner/${path}`).then((rows) => setRecords((r) => ({ ...r, [name]: rows }))).catch(fail);
  }, [fail]);
  const load = useCallback(() => Promise.all([
    api('/owner/commands').then(setCommands),
    api('/owner/dashboard').then(setSummary),
    loadRecords(tabRef.current),
  ]).then(() => setOnline(true)).catch((e) => { console.warn(e); setOnline(false); }), [loadRecords]);
  const loadMe = useCallback(() => api('/owner/me').then(setMe).catch(fail), [fail]);

  useEffect(() => {
    loadMe();
    load();
    const socket = connectSocket();
    let retry;
    socket.on('command', load);
    socket.on('connect', () => { setOnline(true); load(); });
    socket.on('disconnect', () => setOnline(false));
    // An expired token is refused once; load() refreshes it, then we reconnect.
    socket.on('connect_error', () => { clearTimeout(retry); retry = setTimeout(() => { load(); socket.connect(); }, 4000); });
    const poll = setInterval(load, 10000); // safety net if the socket is down
    return () => { clearTimeout(retry); clearInterval(poll); socket.close(); };
  }, [load, loadMe]);

  useEffect(() => { loadRecords(tab); }, [tab, loadRecords]);

  const latest = commands[0];
  const working = commands.some((c) => WORKING.includes(c.status));
  useEffect(() => {
    if (!working) return undefined;
    const fast = setInterval(load, 1500);
    return () => clearInterval(fast);
  }, [working, load]);

  // Keep the newest message in view.
  useEffect(() => {
    const el = scroller.current;
    if (el && tab === 'chat') el.scrollTop = el.scrollHeight;
  }, [latest?.id, latest?.status, tab, lang]);

  if (!me) {
    return (
      <div className="shell">
        <main className="scroll">
          <Empty><span className="spinner" /></Empty>
          {error && (
            <div className="panel">
              <p className="error">{t(lang, error)}</p>
              <button type="button" onClick={() => { setError(''); loadMe(); load(); }}>↻</button>
              <button type="button" className="link" onClick={logout}>{t(lang, 'logout')}</button>
            </div>
          )}
        </main>
      </div>
    );
  }

  const setLanguage = (code) => api('/owner/me/language', { method: 'PUT', body: { lang: code } })
    .then(() => setMe((m) => ({ ...m, lang: code }))).catch(fail);
  // Picking another language also changes the language the voice is understood in. English only changes the screen.
  const choose = (code) => { language.choose(code); if (code !== 'en' && code !== me.lang) setLanguage(code); };

  // A missing detail is answered by simply speaking again.
  const parentId = fixId || (latest?.status === 'needs_info' ? latest.id : null);

  async function send(blob) {
    setError('');
    setSending(true);
    const form = new FormData();
    form.set('audio', blob, 'voice.webm');
    if (parentId && me.name) form.set('parentId', parentId);
    if (me.mode === 'mock') form.set('mockText', mockText);
    try {
      if (!me.name) {
        const r = await api('/owner/me/name', { method: 'POST', form });
        setMe((m) => ({ ...m, name: r.name }));
      } else {
        await api('/owner/commands', { method: 'POST', form });
        setFixId(null);
        setTab('chat');
      }
      await load();
    } catch (e) {
      if (e.status === 422) setError('unclear'); else fail(e);
    } finally {
      setSending(false);
    }
  }

  async function act(id, what, body) {
    setBusy(true);
    setError('');
    try {
      await api(`/owner/commands/${id}/${what}`, { method: 'POST', body });
      if (fixId === id) setFixId(null);
    } catch (e) {
      fail(e);
    } finally {
      await load();
      setBusy(false);
    }
  }

  const header = (
    <header className="bar">
      <span className="title"><Avatar text={me.name} /><strong><bdi>{me.name || t(lang, 'app')}</bdi></strong></span>
      <LanguageBar {...language} choose={choose} />
      <button type="button" className="iconbtn" onClick={logout} title={t(lang, 'logout')} aria-label={t(lang, 'logout')}><Icon name="logout" /></button>
    </header>
  );
  const mock = me.mode === 'mock' && (
    <label className="dev" dir="ltr">Mock mode: the microphone sends this sentence
      <textarea rows="2" data-testid="mock-text" value={mockText} onChange={(e) => setMockText(e.target.value)} />
    </label>
  );
  const problem = error && <button type="button" className="notice" role="alert" onClick={() => setError('')}>{t(lang, error)}</button>;

  // Onboarding: language first, then the business name (spoken).
  if (!me.lang) {
    return (
      <div className="shell">
        {header}
        <main className="scroll">
          <div className="panel">
            <p className="prompt">{t(lang, 'choose_language')}</p>
            {problem}
            {LANGUAGES.map(([code, label]) => (
              <button type="button" key={code} className="row-button" data-testid={`lang-${code}`} onClick={() => { language.choose(code); setLanguage(code); }}>{label}</button>
            ))}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="shell">
      {header}
      {!online && <p className="notice soft">{t(lang, 'offline')}</p>}
      {me.name && summary && (
        <section className="stats">
          <div><small>{t(lang, 'sales')}</small><strong>{money(lang, summary.sales)}</strong></div>
          <div><small>{t(lang, 'received')}</small><strong>{money(lang, summary.received)}</strong></div>
          <div><small>{t(lang, 'pending')}</small><strong>{money(lang, summary.pending)}</strong></div>
        </section>
      )}
      {me.name && (
        <nav className="tabs">
          {TABS.map(([name, icon]) => (
            <button type="button" key={name} data-testid={`tab-${name}`} className={tab === name ? 'sel' : ''} onClick={() => setTab(name)}>
              <Icon name={icon} /><span>{t(lang, name)}</span>
            </button>
          ))}
        </nav>
      )}
      <main className={`scroll ${tab === 'chat' ? 'wallpaper' : ''}`} ref={scroller}>
        {tab === 'chat' ? (
          <div className="thread">
            {!me.name && <div className="msg in"><p>{t(lang, 'say_name')}</p></div>}
            {me.name && !commands.length && <div className="msg in"><p>{t(lang, 'hint')}</p></div>}
            {me.name && [...commands].reverse().map((c) => (
              <Exchange key={c.id} c={c} lang={lang} current={c.id === latest.id} busy={busy} fixing={fixId === c.id}
                onAct={act} onFix={() => setFixId(fixId === c.id ? null : c.id)} />
            ))}
          </div>
        ) : <Records tab={tab} lang={lang} rows={records[tab]} />}
      </main>
      <footer>
        {problem}
        {mock}
        <MicButton lang={lang} busy={sending} onAudio={send} onError={() => setError('mic')}
          hint={!me.name ? t(lang, 'say_name') : fixId ? t(lang, 'fixing') : ''} />
      </footer>
    </div>
  );
}
