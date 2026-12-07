import { useEffect, useRef, useState } from 'react';
import { startPitchAnalyzer } from '../../recognition/pitchAnalyzer.js';
import { computeCalibration } from '../../recognition/pitchGlide.js';
import { playClip } from '../../recognition/glideDemo.js';

const NEED_MS = 1200, TIMEOUT_MS = 12000;
const STEPS = [
  { key: 'low', clip: 'cal-low', text: 'Make your lowest, deepest sound. Ooooo!' },
  { key: 'high', clip: 'cal-high', text: 'Now make your highest, squeakiest sound. Eeeee!' },
];

export default function CalibrationFlow({ onDone, voiceBase = '/audio/pg/' }) {
  const [phase, setPhase] = useState('ready');   // ready | 0 | 1 | retry
  const [progress, setProgress] = useState(0);
  const data = useRef({ low: [], high: [] });
  const doneCb = useRef(onDone); doneCb.current = onDone;

  useEffect(() => {
    if (phase !== 0 && phase !== 1) return;
    const step = STEPS[phase];
    let h, cancelled = false, voiced = 0, last = null, timer;
    (async () => {
      await playClip(`${voiceBase}${step.clip}.mp3`);          // mic stays off while the voice talks
      if (cancelled) return;
      h = await startPitchAnalyzer({
        onFrame: ({ hz }) => {
          const now = performance.now();
          if (last != null && hz != null) voiced += now - last;
          last = now;
          if (hz != null) data.current[step.key].push(hz);
          setProgress(Math.min(1, voiced / NEED_MS));
          if (voiced >= NEED_MS) {
            h.stop(); clearTimeout(timer);
            if (phase === 0) { setProgress(0); setPhase(1); }
            else {
              const cal = computeCalibration(data.current.low, data.current.high);
              if (cal) { playClip(`${voiceBase}cal-done.mp3`); doneCb.current(cal); } else setPhase('retry');
            }
          }
        },
      }).catch(() => setPhase('retry'));
      if (cancelled && h) h.stop();
      timer = setTimeout(() => { h?.stop(); setPhase('retry'); }, TIMEOUT_MS);
    })();
    return () => { cancelled = true; clearTimeout(timer); h?.stop(); };
  }, [phase, voiceBase]);

  const start = () => { data.current = { low: [], high: [] }; setProgress(0); setPhase(0); };
  const btn = { minHeight: 52, padding: '0 28px', fontSize: '1.1rem', borderRadius: 26, border: 'none', background: '#3b4a8f', color: '#fff', cursor: 'pointer' };

  return (
    <div style={{ textAlign: 'center' }}>
      {phase === 'ready' && (<>
        <p style={{ fontSize: '1.25rem' }}>Let's find your voice! I'll ask for a low sound and a high sound.</p>
        <button type="button" style={btn} onClick={start}>Let's go</button>
      </>)}
      {(phase === 0 || phase === 1) && (<>
        <p style={{ fontSize: '1.25rem' }} aria-live="polite">{STEPS[phase].text}</p>
        <div role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}
          style={{ height: 16, borderRadius: 8, background: '#e5e7eb', overflow: 'hidden', maxWidth: 360, margin: '16px auto' }}>
          <div style={{ width: `${progress * 100}%`, height: '100%', background: '#0f9a73' }} />
        </div>
      </>)}
      {phase === 'retry' && (<>
        <p style={{ fontSize: '1.25rem' }}>I couldn't hear that clearly. Make the low sound really low and the high one really high.</p>
        <button type="button" style={btn} onClick={start}>Try again</button>{' '}
        <button type="button" style={{ ...btn, background: '#6b7280' }} onClick={() => onDone(null)}>Skip for now</button>
      </>)}
    </div>
  );
}
