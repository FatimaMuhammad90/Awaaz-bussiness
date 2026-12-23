'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api, connectSocket, logout } from '../lib/api';
import { t } from '../lib/i18n';
import { Avatar, Empty, Icon, LanguageBar, money, useLanguage, when } from './ui';

const KIND = { 'invoice.created': 'bills', 'payment.recorded': 'payment', 'reminder.sent': 'reminder', 'invoice.updated': 'updated' };

/** Everything one shop sent to this customer, oldest first like a chat. */
const feed = (s) => [
  ...s.invoices.map((x) => ({ type: 'invoice', at: x.date, x })),
  ...s.payments.map((x) => ({ type: 'payment', at: x.createdAt, x })),
  ...s.reminders.map((x) => ({ type: 'reminder', at: x.createdAt, x })),
].sort((a, b) => new Date(a.at) - new Date(b.at));

function Item({ lang, type, at, x }) {
  return (
    <div className="msg in" data-testid={type === 'invoice' ? 'invoice' : undefined}>
      {type === 'invoice' && (
        <>
          <p className="status">{t(lang, 'bills')} <bdi dir="ltr">#{x.number}</bdi></p>
          {x.items.map((i, n) => <p key={n} className="between"><bdi>{i.name} × {i.qty}</bdi><bdi>{money(lang, i.qty * i.price)}</bdi></p>)}
          <p className="between total"><span>{t(lang, 'total')}</span><bdi>{money(lang, x.total)}</bdi></p>
          <p className="between"><span>{t(lang, 'pending')}</span><bdi>{money(lang, x.total - x.paid)}</bdi></p>
          <span className={`tag ${x.status}`}>{t(lang, x.status)}</span>
        </>
      )}
      {type === 'payment' && <><p className="status">{t(lang, 'payment')}</p><p><bdi>{money(lang, x.amount)}</bdi></p></>}
      {type === 'reminder' && <><p className="status warn">{t(lang, 'reminder')}</p><p><bdi>{money(lang, x.amountDue)}</bdi></p></>}
      <time dir="ltr">{when(at)}</time>
    </div>
  );
}

export default function Customer() {
  const language = useLanguage();
  const { lang } = language;
  const [shops, setShops] = useState(null);
  const [open, setOpen] = useState(0);
  const [toast, setToast] = useState(null);
  const load = useCallback(() => api('/customer/overview').then(setShops).catch((e) => console.warn(e)), []);

  useEffect(() => {
    load();
    const socket = connectSocket();
    let retry;
    socket.on('connect', load);
    socket.on('notification', (n) => { setToast(n); load(); });
    socket.on('connect_error', () => { clearTimeout(retry); retry = setTimeout(() => { load(); socket.connect(); }, 4000); });
    const poll = setInterval(load, 20000);
    return () => { clearTimeout(retry); clearInterval(poll); socket.close(); };
  }, [load]);

  const shop = shops?.[open] || shops?.[0];
  return (
    <div className="shell">
      <header className="bar">
        <span className="title"><Avatar text={shop?.business} /><strong><bdi>{shop?.business || t(lang, 'customer')}</bdi></strong></span>
        <LanguageBar {...language} />
        <button type="button" className="iconbtn" onClick={logout} title={t(lang, 'logout')} aria-label={t(lang, 'logout')}><Icon name="logout" /></button>
      </header>
      {toast && (
        <button type="button" className="notice good" data-testid="toast" onClick={() => setToast(null)}>
          {t(lang, 'new_alert')}: {t(lang, KIND[toast.type] || 'new_alert')}
        </button>
      )}
      {shops?.length > 1 && (
        <nav className="tabs">
          {shops.map((s, i) => <button type="button" key={i} className={s === shop ? 'sel' : ''} onClick={() => setOpen(i)}><span>{s.business}</span></button>)}
        </nav>
      )}
      <main className="scroll wallpaper">
        {!shops ? <Empty><span className="spinner" /></Empty> : !shop || !feed(shop).length ? <Empty>{t(lang, 'empty')}</Empty> : (
          <div className="thread">{feed(shop).map((f) => <Item key={`${f.type}-${f.x._id}`} lang={lang} {...f} />)}</div>
        )}
      </main>
    </div>
  );
}
