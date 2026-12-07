// Pure DSP: YIN pitch detection. Works for children (to ~700 Hz) and adults (from ~70 Hz).
import { decimate, rms } from './formantTracker.js';

export function yin(samples, rate, { minHz = 70, maxHz = 700, threshold = 0.15 } = {}) {
  const half = Math.floor(samples.length / 2);
  const tauMin = Math.max(2, Math.floor(rate / maxHz));
  const tauMax = Math.min(half - 1, Math.floor(rate / minHz));
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < half; i++) { const x = samples[i] - samples[i + tau]; s += x * x; }
    d[tau] = s;
  }
  const c = new Float32Array(tauMax + 2);
  c[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; c[tau] = run ? (d[tau] * tau) / run : 1; }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (c[t] < threshold) { while (t + 1 <= tauMax && c[t + 1] < c[t]) t++; tau = t; break; }
  }
  if (tau < 0) return null;
  const a = c[tau - 1], b = c[tau], g = tau + 1 <= tauMax ? c[tau + 1] : c[tau];
  const den = a - 2 * b + g;
  const shift = den ? (0.5 * (a - g)) / den : 0;
  return { hz: rate / (tau + shift), clarity: 1 - b };
}

/** native-rate frame (~40 ms) -> { hz, clarity } or null when quiet / unvoiced */
export function pitchFrame(samples, nativeRate, { minRms = 0.01, ...opts } = {}) {
  if (rms(samples) < minRms) return null;
  const { data, rate } = decimate(samples, nativeRate);
  return yin(data, rate, opts);
}
