// "Hear it": plays the exact glide the child is asked to copy, as a soft "oooo" sound,
// scaled to their own range. Browser-only. Call from a click handler (autoplay rules).

export function demoStartHz(cal, direction, targetSt) {
  if (!cal) return direction === 'down' ? 400 : 260;
  const slack = Math.max(0, cal.rangeSt - targetSt);
  const st = direction === 'down' ? cal.rangeSt - 0.2 * slack : 0.2 * slack;
  return cal.lowHz * Math.pow(2, st / 12);
}

export function playGlideDemo({ startHz, semitones, direction, ms = 1400 }) {
  return new Promise((resolve) => {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const t0 = ctx.currentTime + 0.05, dur = ms / 1000;
    const endHz = startHz * Math.pow(2, ((direction === 'down' ? -1 : 1) * semitones) / 12);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startHz, t0);
    osc.frequency.setValueAtTime(startHz, t0 + 0.25);                 // hold, then slide
    osc.frequency.exponentialRampToValueAtTime(endHz, t0 + dur * 0.8);
    // two band-pass filters approximate an "oo" vowel
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 350; f1.Q.value = 4;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 850; f2.Q.value = 4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.08);
    g.gain.setValueAtTime(0.5, t0 + dur - 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(f1); osc.connect(f2); f1.connect(g); f2.connect(g); g.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
    osc.onended = () => { ctx.close(); resolve(); };
  });
}

/** Plays an mp3 (the cute voice lines). Resolves true if it played, false if missing/blocked. */
export function playClip(url) {
  return new Promise((resolve) => {
    try {
      const a = new Audio(url);
      a.onended = () => resolve(true);
      a.onerror = () => resolve(false);
      a.play().catch(() => resolve(false));
    } catch { resolve(false); }
  });
}
