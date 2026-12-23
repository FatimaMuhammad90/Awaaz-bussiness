import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getSession, onSession } from './api';
import Login from './Login';
import Owner from './Owner';
import Customer from './Customer';
import './style.css';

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

function App() {
  const [session, set] = useState(getSession());
  useEffect(() => onSession(set), []);
  if (!session) return <Login />;
  return session.role === 'owner' ? <Owner /> : <Customer />;
}
createRoot(document.getElementById('root')).render(<Safe><App /></Safe>);
