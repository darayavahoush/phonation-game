// Pure logic for pitch-glide levels. Scores DIRECTION of change relative to where the child
// started, never absolute pitch, so any voice (child or adult) can pass.

export const DEFAULT_RANGE_ST = 6; // used until the child has done the range check
export const hzToSt = (hz, refHz) => 12 * Math.log2(hz / refHz);

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const percentile = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

/** How many semitones this level asks for, scaled to the child's own range. */
export function resolveTargetSt(target, rangeSt) {
  if (target.fixedSt != null) return target.fixedSt;
  const range = rangeSt ?? DEFAULT_RANGE_ST;
  const raw = Math.round(target.fraction * range);
  const cap = Math.max(target.minSt ?? 1, Math.min(target.maxSt ?? 8, Math.floor(range * 0.8)));
  return Math.max(target.minSt ?? 1, Math.min(raw, cap));
}

/** lowHzList / highHzList: pitches (Hz) gathered while the child made a low, then a high sound. */
export function computeCalibration(lowHzList, highHzList) {
  if (lowHzList.length < 8 || highHzList.length < 8) return null;
  const lowHz = percentile(lowHzList, 0.25);
  const highHz = percentile(highHzList, 0.75);
  const rangeSt = 12 * Math.log2(highHz / lowHz);
  if (!(rangeSt >= 3)) return null; // too narrow to trust: ask them to try again
  return { lowHz, highHz, rangeSt };
}

/**
 * Feed it one pitch reading per frame (Hz or null). Returns state:
 * { phase: 'idle'|'tracking'|'done', startHz, deltaSt, progress 0..1, hz,
 *   done, ended, wrongWay }
 * direction 'steady' = just keep a voiced sound going for holdMs (no pitch change needed).
 */
export function createGlideJudge(target, targetSt, o = {}) {
  const dir = target.direction;
  const {
    startMs = 150, gapMs = 450, tolerance = 0.9,
    holdMs = target.holdMs ?? (dir === 'steady' ? 1000 : 150),
  } = o;
  let recent = [], voicedSince = null, lockBuf = [];
  let phase = 'idle', startHz = null, lastVoiced = 0, reachedSince = null, steadyMs = 0, lastT = null;

  const reset = () => { recent = []; voicedSince = null; lockBuf = []; phase = 'idle'; startHz = null; reachedSince = null; steadyMs = 0; };

  return {
    reset,
    update(hz, now) {
      const dt = lastT == null ? 0 : now - lastT; lastT = now;
      const out = { phase, startHz, deltaSt: 0, progress: 0, hz: null, done: false, ended: false, wrongWay: false };
      if (phase === 'done') return { ...out, phase, done: true, progress: 1 };

      if (hz != null) { recent.push(hz); if (recent.length > 5) recent.shift(); lastVoiced = now; }
      const sm = hz != null ? median(recent) : null;
      out.hz = sm;

      if (dir === 'steady') {
        if (hz != null) steadyMs += dt; else if (now - lastVoiced > 250) steadyMs = 0;
        out.progress = Math.min(1, steadyMs / holdMs);
        out.phase = steadyMs > 0 ? 'tracking' : 'idle';
        if (hz != null && !startHz) startHz = sm;
        out.startHz = startHz;
        out.deltaSt = sm && startHz ? hzToSt(sm, startHz) : 0;
        if (steadyMs >= holdMs) { phase = 'done'; return { ...out, phase, done: true, progress: 1 }; }
        if (steadyMs === 0) startHz = null;
        return out;
      }

      if (phase === 'idle') {
        if (hz == null) { voicedSince = null; lockBuf = []; recent = []; return out; }
        if (voicedSince == null) voicedSince = now;
        lockBuf.push(hz);
        if (now - voicedSince >= startMs) { phase = 'tracking'; startHz = median(lockBuf); reachedSince = null; out.phase = phase; out.startHz = startHz; }
        return out;
      }

      // tracking
      out.phase = 'tracking'; out.startHz = startHz;
      if (hz == null) {
        if (now - lastVoiced > gapMs) { reset(); return { ...out, phase: 'idle', startHz: null, ended: true }; }
        return out;
      }
      const sign = dir === 'up' ? 1 : -1;
      const delta = sign * hzToSt(sm, startHz);
      out.deltaSt = delta;
      out.progress = Math.max(0, Math.min(1, delta / targetSt));
      out.wrongWay = delta <= -2;
      if (delta >= targetSt * tolerance) {
        if (reachedSince == null) reachedSince = now;
        if (now - reachedSince >= holdMs) { phase = 'done'; return { ...out, phase, done: true, progress: 1 }; }
      } else reachedSince = null;
      return out;
    },
  };
}
