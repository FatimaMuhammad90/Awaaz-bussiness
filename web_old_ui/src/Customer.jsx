import React, { useCallback, useEffect, useState } from 'react';
import { api, connectSocket, logout } from './api';
import { t } from './i18n';

const STATUS = { paid: '✅', partly_paid: '🟡', unpaid: '🔴' };
const KIND = { 'invoice.created': '🧾', 'payment.recorded': '💵', 'reminder.sent': '🔔', 'invoice.updated': '🏷️' };
const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`;
const day = (d) => new Date(d).toLocaleDateString('en-GB');

export default function Customer() {
  const [shops, setShops] = useState([]);
  const [toast, setToast] = useState(null);
  const load = useCallback(() => api('/customer/overview').then(setShops).catch(() => {}), []);
  useEffect(() => {
    load();
    const socket = connectSocket();
    socket.on('notification', (n) => { setToast(n); load(); });
    return () => { socket.close(); };
  }, [load]);

  return (
    <main>
      <header><strong>🧍 {t('urd', 'customer')}</strong><button onClick={logout}>🚪 {t('urd', 'logout')}</button></header>
      {toast && <p className="toast" data-testid="toast" onClick={() => setToast(null)}>{KIND[toast.type] || '🔔'} {t('urd', 'alerts')}</p>}
      {!shops.length && <div className="card huge">📭</div>}
      {shops.map((s, i) => (
        <section key={i} className="card">
          <h2>🏪 {s.business}</h2>
          <h3>🧾 {t('urd', 'bills')}</h3>
          <ul>
            {s.invoices.map((inv) => (
              <li key={inv._id} data-testid="invoice">
                <span>{STATUS[inv.status]}</span>
                <bdi dir="ltr">#{inv.number} · {rs(inv.total)} · {t('urd', 'pending')} {rs(inv.total - inv.paid)} · {day(inv.date)}</bdi>
              </li>
            ))}
          </ul>
          <h3>💵</h3>
          <ul>{s.payments.map((p) => <li key={p._id}><bdi dir="ltr">{rs(p.amount)} · {day(p.createdAt)}</bdi></li>)}</ul>
          <h3>🔔 {t('urd', 'alerts')}</h3>
          <ul>{s.reminders.map((r) => <li key={r._id}><bdi dir="ltr">🔔 {rs(r.amountDue)} · {day(r.createdAt)}</bdi></li>)}</ul>
        </section>
      ))}
    </main>
  );
}
