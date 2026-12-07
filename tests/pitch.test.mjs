import { pitchFrame } from '../recognition/pitchTracker.js';
import { createGlideJudge, resolveTargetSt, computeCalibration } from '../recognition/pitchGlide.js';
const fs = 48000;
function glide(f0, f1, secs) { // harmonic-rich chirp
  const n = Math.round(fs * secs), x = new Float32Array(n); let ph = 0;
  for (let i = 0; i < n; i++) { const f = f0 * Math.pow(f1 / f0, i / n); ph += 2 * Math.PI * f / fs;
    x[i] = 0.3 * (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.3 * Math.sin(3 * ph)); }
  return x;
}
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };

// 1. tracker accuracy on steady tones (child + adult range)
for (const f of [110, 200, 300, 450, 600]) {
  const x = glide(f, f, 0.2); const p = pitchFrame(x.subarray(2000, 4048), fs);
  ok(p && Math.abs(p.hz - f) / f < 0.02, `tracker ${f} Hz -> ${p && p.hz.toFixed(1)}`);
}
// 2. track a glide and drive the judge
function run(target, hzSeq, targetSt, stepMs = 16) {
  const j = createGlideJudge(target, targetSt); let s, t = 0, ended = false;
  for (const hz of hzSeq) { s = j.update(hz, t); t += stepMs; if (s.ended) ended = true; if (s.done) break; }
  return { s, ended };
}
const seq = (a, b, secs) => Array.from({ length: Math.round(secs * 1000 / 16) }, (_, i) => a * Math.pow(b / a, i / (secs * 1000 / 16)));
const up3 = { direction: 'up' }, down3 = { direction: 'down' };
ok(run(up3, [...seq(250, 250, .3), ...seq(250, 250 * 2 ** (3 / 12), .8), ...seq(250 * 2 ** (3 / 12), 250 * 2 ** (3 / 12), .4)], 3).s.done, 'up 3 st passes');
ok(!run(up3, [...seq(250, 250, .3), ...seq(250, 250 * 2 ** (1 / 12), .8)], 3).s.done, 'up only 1 st does not pass 3 st');
ok(run(down3, [...seq(400, 400, .3), ...seq(400, 400 * 2 ** (-3 / 12), .8), ...seq(300, 300, .4)], 3).s.done, 'down 3 st passes');
ok(run(up3, [...seq(250, 250, .3), ...seq(250, 250 * 2 ** (-3 / 12), .8)], 3).s.wrongWay, 'wrong way flagged');
ok(run({ direction: 'up' }, [...seq(250, 250, .3), ...seq(250, 258, .4), ...Array(40).fill(null)], 3).ended, 'attempt that stops early ends');
ok(run({ direction: 'steady', holdMs: 1000 }, seq(280, 285, 1.3), 0).s.done, 'steady hum passes with any pitch');
// same STEP passes for a child (high voice) and an adult (low voice): absolute pitch irrelevant
ok(run(up3, [...seq(120, 120, .3), ...seq(120, 120 * 2 ** (3 / 12), .8), ...seq(150, 150, .4)], 3).s.done, 'adult voice passes up 3 st');
// 3. scaling to range
ok(resolveTargetSt({ fraction: .6, minSt: 4, maxSt: 8 }, 12) === 7, 'range 12 -> 7 st at 0.6');
ok(resolveTargetSt({ fraction: .6, minSt: 4, maxSt: 8 }, undefined) === 4, 'no calibration -> default 6 -> 4 st');
ok(resolveTargetSt({ fraction: .15, minSt: 1, maxSt: 2 }, 4) === 1, 'small range keeps tiny step at 1 st');
const lows = Array(20).fill(0).map((_, i) => 220 + i), highs = Array(20).fill(0).map((_, i) => 440 + i);
const cal = computeCalibration(lows, highs); ok(cal && cal.rangeSt > 10 && cal.rangeSt < 14, `calibration range ${cal && cal.rangeSt.toFixed(1)} st`);
ok(computeCalibration(Array(20).fill(300), Array(20).fill(310)) === null, 'too-narrow range rejected');
process.exit(fail ? 1 : 0);
