import React, { useEffect, useRef, useState } from 'react';
import { t } from './i18n';

/** One large button: tap to record, tap again to send. Stops by itself after 30 seconds. */
export default function MicButton({ lang, onAudio, onError, disabled }) {
  const [recording, setRecording] = useState(false);
  const rec = useRef(null);
  const timer = useRef(null);
  useEffect(() => () => { clearTimeout(timer.current); if (rec.current?.state === 'recording') rec.current.stop(); }, []);

  async function toggle() {
    if (recording) return rec.current.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        clearTimeout(timer.current);
        stream.getTracks().forEach((x) => x.stop());
        setRecording(false);
        onAudio(new Blob(chunks, { type: r.mimeType }));
      };
      r.start();
      rec.current = r;
      timer.current = setTimeout(() => r.state === 'recording' && r.stop(), 30000);
      setRecording(true);
    } catch {
      onError(t(lang, 'mic'));
    }
  }
  return (
    <button className={`mic ${recording ? 'on' : ''}`} onClick={toggle} disabled={disabled} data-testid="mic">
      <span>{recording ? '⏹️' : '🎤'}</span>
      {t(lang, recording ? 'stop' : 'speak')}
    </button>
  );
}
