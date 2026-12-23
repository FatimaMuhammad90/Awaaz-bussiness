'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSession, onSession } from '../lib/api';
import Login from './Login';
import Owner from './Owner';
import Customer from './Customer';

const SCREENS = { login: Login, owner: Owner, customer: Customer };

/** If a screen ever crashes, offer a reload instead of a blank page. */
class Safe extends React.Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(e) { console.error(e); }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="shell"><div className="panel">
        <p className="prompt">دوبارہ کھولیں · Something went wrong</p>
        <button type="button" className="row-button" onClick={() => window.location.reload()}>↻ Reload</button>
      </div></div>
    );
  }
}

/**
 * Sends each visitor to the page that matches their session: /login, /owner or /customer.
 * The session lives in the browser, so nothing is drawn until the page is running there.
 * The API still checks the token and role on every request.
 */
export default function ClientApp({ page }) {
  const router = useRouter();
  const [session, set] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    set(getSession());
    setMounted(true);
    return onSession(set);
  }, []);

  const target = !session ? 'login' : session.role === 'owner' ? 'owner' : 'customer';
  useEffect(() => { if (mounted && page !== target) router.replace(`/${target}`); }, [mounted, page, target, router]);

  if (!mounted || page !== target) return null;
  const Screen = SCREENS[target];
  return <Safe><Screen /></Safe>;
}
