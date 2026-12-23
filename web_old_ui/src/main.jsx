import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getSession, onSession } from './api';
import Login from './Login';
import Owner from './Owner';
import Customer from './Customer';
import './style.css';

function App() {
  const [session, set] = useState(getSession());
  useEffect(() => onSession(set), []);
  if (!session) return <Login />;
  return session.role === 'owner' ? <Owner /> : <Customer />;
}
createRoot(document.getElementById('root')).render(<App />);
