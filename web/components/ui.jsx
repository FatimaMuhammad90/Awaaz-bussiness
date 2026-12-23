'use client';

import React, { useEffect, useState } from 'react';
import { HTML_LANG, UI_LANGUAGES, dirOf, t } from '../lib/i18n';
import { p } from '../lib/phrases';

const PATHS = {
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm6-3a6 6 0 0 1-12 0M12 18v3',
  send: 'M4 12l16-8-6 16-3-6-7-2Z',
  check: 'M5 12.5l4.5 4.5L19 7',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Z',
  chat: 'M4 5h16v11H9l-5 4V5Z',
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 8a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.5m2 3a6 6 0 0 1 3 5',
  box: 'M4 8l8-4 8 4v9l-8 4-8-4V8Zm0 0l8 4 8-4m-8 4v9',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  logout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9',
  erase: 'M9 5h11v14H9l-6-7 6-7Zm3 4l5 6m0-6l-5 6',
};
export const Icon = ({ name }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

/** The user's own language plus the English switch, remembered on this device. */
export function useLanguage(saved) {
  const [own, setOwn] = useState(() => read('awaaz-lang', 'urd'));
  const [english, setEnglish] = useState(() => read('awaaz-english', '') === '1');
  useEffect(() => { if (saved) { setOwn(saved); write('awaaz-lang', saved); } }, [saved]);
  const lang = english ? 'en' : saved || own;
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang] || 'ur';
    document.documentElement.dir = dirOf(lang);
  }, [lang]);
  const choose = (code) => {
    const en = code === 'en';
    setEnglish(en);
    write('awaaz-english', en ? '1' : '');
    if (!en) { setOwn(code); write('awaaz-lang', code); }
  };
  return { lang, own: saved || own, choose };
}

/** One-tap English switch and the full list of 7 screen languages. */
export function LanguageBar({ lang, own, choose }) {
  const ownName = UI_LANGUAGES.find(([c]) => c === own)?.[1];
  return (
    <div className="langbar">
      <button type="button" className="pill" data-testid="english-toggle" onClick={() => choose(lang === 'en' ? own : 'en')}>
        {lang === 'en' ? ownName : 'English'}
      </button>
      <label className="pill select" title={t(lang, 'language')}>
        <Icon name="globe" />
        <select aria-label={t(lang, 'language')} data-testid="language-select" value={lang} onChange={(e) => choose(e.target.value)}>
          {UI_LANGUAGES.map(([c, name]) => <option key={c} value={c}>{name}</option>)}
        </select>
      </label>
    </div>
  );
}

export const Avatar = ({ text }) => <span className="avatar">{(text || 'A').trim().charAt(0).toUpperCase()}</span>;
export const Empty = ({ children }) => <p className="empty">{children}</p>;
export const money = (lang, n) => {
  const v = Number(n || 0).toLocaleString('en-US');
  return lang === 'en' ? `Rs ${v}` : `${v} ${p(lang, 'rs')}`;
};
export const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
