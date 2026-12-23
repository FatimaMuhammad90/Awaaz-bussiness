import React, { useState } from 'react';
import { api, setSession } from './api';
import { t } from './i18n';

/** Phone + 6-digit code entered on a large on-screen keypad (no keyboard typing needed). */
export default function Login() {
  const [role, setRole] = useState('owner');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const value = sent ? code : phone;
  const set = sent ? setCode : setPhone;
  const max = sent ? 6 : 11;

  async function next() {
    setError('');
    try {
      if (!sent) { await api('/auth/otp/request', { method: 'POST', body: { phone, role } }); setSent(true); } else {
        setSession(await api('/auth/otp/verify', { method: 'POST', body: { phone, role, code } }));
      }
    } catch (e) { setError(e.message); setCode(''); }
  }
  return (
    <main className="card">
      <h1>🎙️ آواز</h1>
      {!sent && (
        <div className="row">
          {[['owner', '🏪'], ['customer', '🧍']].map(([r, icon]) => (
            <button key={r} data-testid={`role-${r}`} className={role === r ? 'sel' : ''} onClick={() => setRole(r)}>{icon} {t('urd', r)}</button>
          ))}
        </div>
      )}
      <p>{sent ? `🔑 ${t('urd', 'code')}` : `📱 ${t('urd', 'phone')}`}</p>
      <output dir="ltr" data-testid="display">{value || '—'}</output>
      <div className="pad" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✔'].map((k) => (
          <button key={k} data-testid={`key-${k}`} className={k === '✔' ? 'yes' : ''}
            onClick={() => (k === '⌫' ? set(value.slice(0, -1)) : k === '✔' ? next() : set((value + k).slice(0, max)))}>{k}</button>
        ))}
      </div>
      {sent && <button onClick={() => { setSent(false); setCode(''); }}>↩️</button>}
      {error && <p className="error" dir="ltr">⚠️ {error}</p>}
    </main>
  );
}
