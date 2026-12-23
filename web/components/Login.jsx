'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api, setSession } from '../lib/api';
import { t } from '../lib/i18n';
import { Icon, LanguageBar, useLanguage } from './ui';

/** Phone + 6-digit code entered on an on-screen keypad (a keyboard also works). */
export default function Login() {
  const language = useLanguage();
  const { lang } = language;
  const [role, setRole] = useState('owner');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const value = sent ? code : phone;
  const max = sent ? 6 : 11;

  const press = (k) => {
    if (busy) return;
    const set = sent ? setCode : setPhone;
    if (k === '⌫') set((v) => v.slice(0, -1));
    else if (k === '✔') next();
    else set((v) => (v + k).slice(0, max));
  };

  async function next() {
    if (busy || !value) return;
    setBusy(true);
    setError('');
    try {
      if (!sent) {
        await api('/auth/otp/request', { method: 'POST', body: { phone, role } });
        setSent(true);
      } else {
        setSession(await api('/auth/otp/verify', { method: 'POST', body: { phone, role, code } }));
      }
    } catch (e) {
      console.warn(e.message);
      setError(e.status === 429 ? 'too_many' : e.status >= 400 && e.status < 500 ? 'bad_input' : 'error');
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('select')) return;
      if (e.key === 'Enter' && e.target.closest?.('button')) return; // Enter presses the focused button
      const k = /^\d$/.test(e.key) ? e.key : e.key === 'Backspace' ? '⌫' : e.key === 'Enter' ? '✔' : null;
      if (k) { e.preventDefault(); pressRef.current(k); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="shell login">
      <header className="bar">
        <span className="title"><Icon name="chat" /> {t(lang, 'app')}</span>
        <LanguageBar {...language} />
      </header>
      <main className="scroll">
        <div className="panel">
          {!sent && (
            <div className="segment">
              {['owner', 'customer'].map((r) => (
                <button type="button" key={r} data-testid={`role-${r}`} className={role === r ? 'sel' : ''} onClick={() => setRole(r)}>{t(lang, r)}</button>
              ))}
            </div>
          )}
          <p className="prompt">{t(lang, sent ? 'code' : 'phone')}</p>
          <output dir="ltr" data-testid="display">{value || (sent ? '••••••' : '03XXXXXXXXX')}</output>
          <div className="pad" dir="ltr">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✔'].map((k) => (
              <button type="button" key={k} data-testid={`key-${k}`} className={k === '✔' ? 'primary' : ''} disabled={busy}
                aria-label={k === '⌫' ? 'Delete' : k === '✔' ? 'OK' : k} onClick={() => press(k)}>
                {k === '⌫' ? <Icon name="erase" /> : k === '✔' ? <Icon name="check" /> : k}
              </button>
            ))}
          </div>
          {sent && <button type="button" className="link" onClick={() => { setSent(false); setCode(''); setError(''); }}>{t(lang, 'back')}</button>}
          {error && <p className="error" role="alert">{t(lang, error)}</p>}
        </div>
      </main>
    </div>
  );
}
