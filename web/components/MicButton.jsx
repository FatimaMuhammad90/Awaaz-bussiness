'use client';

import React, { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';
import { Icon } from './ui';

const MAX_SECONDS = 30;

/** Tap to record, tap again to send. Stops by itself after 30 seconds. */
export default function MicButton({ lang, onAudio, onError, busy, hint }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const rec = useRef(null);
  const starting = useRef(false);
  const alive = useRef(true);
  const send = useRef(onAudio);
  send.current = onAudio; // use the newest handler when the recording ends

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; if (rec.current?.state === 'recording') rec.current.stop(); };
  }, []);
  useEffect(() => {
    if (!recording) return undefined;
    setSeconds(0);
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    const limit = setTimeout(() => rec.current?.state === 'recording' && rec.current.stop(), MAX_SECONDS * 1000);
    return () => { clearInterval(tick); clearTimeout(limit); };
  }, [recording]);

  async function toggle() {
    if (recording) { if (rec.current?.state === 'recording') rec.current.stop(); return; }
    if (starting.current) return;
    starting.current = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((x) => x.stop());
        if (!alive.current) return; // screen was closed: do not send
        setRecording(false);
        send.current(new Blob(chunks, { type: r.mimeType }));
      };
      r.start();
      rec.current = r;
      setRecording(true);
    } catch {
      stream?.getTracks().forEach((x) => x.stop());
      onError();
    } finally {
      starting.current = false;
    }
  }

  const label = busy ? t(lang, 'sending') : recording ? t(lang, 'stop') : hint || t(lang, 'speak');
  return (
    <div className="composer">
      <div className={`composer-text ${recording ? 'rec' : ''}`} aria-live="polite">
        {recording && <><span className="dot" /><bdi dir="ltr">0:{String(Math.min(seconds, MAX_SECONDS)).padStart(2, '0')}</bdi></>}
        <span>{label}</span>
      </div>
      <button type="button" className={`mic ${recording ? 'on' : ''}`} onClick={toggle} disabled={busy} data-testid="mic" aria-label={label}>
        <Icon name={recording ? 'send' : 'mic'} />
      </button>
    </div>
  );
}
