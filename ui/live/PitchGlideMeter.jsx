import { useEffect, useMemo, useRef, useState } from 'react';
import { startPitchAnalyzer } from '../../recognition/pitchAnalyzer.js';
import { createGlideJudge, resolveTargetSt } from '../../recognition/pitchGlide.js';
import { playGlideDemo, playClip, demoStartHz } from '../../recognition/glideDemo.js';

const TRAIL_MS = 4000;

const MESSAGES = {
  idle: { up: 'Start low, then slide up!', down: 'Start high, then slide down!', steady: 'Make a long, steady "oooo"' },
  go: 'Keep going!',
  wrongUp: 'Try sliding up instead',
  wrongDown: 'Try sliding down instead',
  roomUp: 'Start a little lower',
  roomDown: 'Start a little higher',
  again: "Nice try! Let's go again.",
  done: 'Yay! You did it!',
};

export default function PitchGlideMeter({
  level, calibration, active = true, onSuccess, onStruggle, voiceBase = '/audio/pg/', height = 260,
}) {
  const target = level.target;
  const dir = target.direction;
  const targetSt = dir === 'steady' ? 0 : resolveTargetSt(target, calibration?.rangeSt);
  const judge = useMemo(() => createGlideJudge(target, targetSt), [target, targetSt]);

  const canvasRef = useRef(null);
  const trail = useRef([]);
  const st = useRef({ phase: 'idle', progress: 0, deltaSt: 0 });
  const mutedUntil = useRef(0);
  const attempts = useRef(0);
  const roomChecked = useRef(false);
  const doneRef = useRef(false);
  const cb = useRef({});
  cb.current = { onSuccess, onStruggle, level };   // keep the mic running even if the parent re-renders
  const [msgKey, setMsgKey] = useState('idle');
  const [hearing, setHearing] = useState(false);
  const [nudge, setNudge] = useState(false);

  useEffect(() => { judge.reset(); doneRef.current = false; attempts.current = 0; setMsgKey('idle'); setNudge(false); }, [judge]);

  useEffect(() => {
    if (!active) return;
    let h, cancelled = false;
    const onFrame = ({ hz }) => {
      const now = performance.now();
      const s = judge.update(now < mutedUntil.current ? null : hz, now);
      st.current = s;
      trail.current.push({ t: now, st: s.phase === 'tracking' ? s.deltaSt : s.hz != null ? 0 : null });
      while (trail.current.length && now - trail.current[0].t > TRAIL_MS) trail.current.shift();

      let key = 'idle';
      if (s.done) key = 'done';
      else if (s.ended) key = 'again';
      else if (s.phase === 'tracking') {
        key = 'go';
        if (s.wrongWay) key = dir === 'up' ? 'wrongUp' : 'wrongDown';
        if (calibration && dir !== 'steady' && !roomChecked.current) {
          roomChecked.current = true;
          const startSt = 12 * Math.log2(s.startHz / calibration.lowHz);
          if (dir === 'up' && startSt + targetSt > calibration.rangeSt + 1) key = 'roomUp';
          if (dir === 'down' && startSt - targetSt < -1) key = 'roomDown';
        }
      }
      if (s.phase === 'idle') roomChecked.current = false;
      setMsgKey((prev) => (prev === 'done' ? prev : (key === 'idle' && prev === 'again') ? prev : key));

      if (s.ended) {
        attempts.current += 1;
        if (attempts.current >= 2) setNudge(true);
        if (attempts.current >= 4) cb.current.onStruggle?.(cb.current.level, attempts.current);
      }
      if (s.done && !doneRef.current) {
        doneRef.current = true;
        mutedUntil.current = Infinity;
        playClip(`${voiceBase}${Math.random() < 0.5 ? 'yay' : 'wow'}.mp3`);
        cb.current.onSuccess?.(cb.current.level);
      }
    };
    startPitchAnalyzer({ onFrame })
      .then((a) => { if (cancelled) a.stop(); else h = a; })
      .catch(() => setMsgKey('micError'));
    return () => { cancelled = true; h?.stop(); };
  }, [active, judge, calibration, dir, targetSt, voiceBase]);

  // drawing
  useEffect(() => {
    const cv = canvasRef.current; if (!cv) return;
    const ctx = cv.getContext('2d');
    let raf;
    const range = dir === 'steady' ? 3 : targetSt + 2;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const now = performance.now(), dotX = w * 0.78, mid = h / 2;
      const Y = (v) => mid - (v / range) * (mid - 16);
      const X = (t) => dotX - ((now - t) / TRAIL_MS) * dotX;
      const s = st.current;

      if (dir !== 'steady') {
        const ty = Y(dir === 'up' ? targetSt : -targetSt);
        ctx.fillStyle = 'rgba(20,160,120,0.16)';
        if (dir === 'up') ctx.fillRect(0, 0, w, ty); else ctx.fillRect(0, ty, w, h - ty);
        ctx.setLineDash([8, 6]); ctx.lineWidth = 3; ctx.strokeStyle = '#0f9a73';
        ctx.beginPath(); ctx.moveTo(0, ty); ctx.lineTo(w, ty); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(60,74,143,0.25)';
      ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();

      ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = s.done ? '#0f9a73' : '#3b4a8f';
      let open = false; ctx.beginPath();
      let last = null;
      for (const p of trail.current) {
        if (p.st == null) { open = false; continue; }
        const x = X(p.t), y = Y(Math.max(-range, Math.min(range, p.st)));
        if (!open) { ctx.moveTo(x, y); open = true; } else ctx.lineTo(x, y);
        last = { x, y };
      }
      ctx.stroke();
      if (last && now - trail.current[trail.current.length - 1].t < 200) {
        ctx.fillStyle = s.done ? '#0f9a73' : '#f59e0b';
        ctx.beginPath(); ctx.arc(last.x, last.y, 13, 0, 7); ctx.fill();
      }
      ctx.fillStyle = '#0f9a73'; ctx.fillRect(0, h - 8, w * (s.progress || 0), 8);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [dir, targetSt]);

  const hear = async () => {
    if (hearing) return;
    setHearing(true); mutedUntil.current = Infinity;
    await playClip(`${voiceBase}${level.id}.mp3`);
    await playGlideDemo({
      startHz: demoStartHz(calibration, dir, targetSt),
      semitones: dir === 'steady' ? 0 : targetSt,
      direction: dir,
      ms: dir === 'steady' ? 1200 : 1500,
    });
    mutedUntil.current = performance.now() + 300;
    setHearing(false); setNudge(false);
  };

  const msg = msgKey === 'idle' ? MESSAGES.idle[dir]
    : msgKey === 'micError' ? 'The microphone is blocked. Allow it in the browser address bar.'
    : MESSAGES[msgKey];

  return (
    <div>
      <canvas ref={canvasRef} role="img" aria-label="Your voice pitch going up and down"
        style={{ width: '100%', height, display: 'block', borderRadius: 16, background: 'var(--meter-bg, #f4f6fb)' }} />
      <p aria-live="polite" style={{ fontSize: '1.25rem', margin: '12px 0 8px', textAlign: 'center' }}>{msg}</p>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <button type="button" onClick={hear} disabled={hearing} aria-label="Hear how it sounds"
          style={{ minHeight: 52, padding: '0 28px', fontSize: '1.1rem', borderRadius: 26, border: 'none',
            background: nudge ? '#f59e0b' : '#3b4a8f', color: '#fff', cursor: hearing ? 'default' : 'pointer' }}>
          {hearing ? 'Listen…' : nudge ? 'Listen first, then try!' : 'Listen'}
        </button>
      </div>
    </div>
  );
}
