// Browser-only: mic -> pitch (Hz) every animation frame. onFrame({ hz: number|null }).
import { pitchFrame } from './pitchTracker.js';

export async function startPitchAnalyzer({ onFrame, minRms = 0.012 } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  an.smoothingTimeConstant = 0;
  src.connect(an);
  const buf = new Float32Array(an.fftSize);
  let raf = 0, stopped = false;
  const tick = () => {
    if (stopped) return;
    an.getFloatTimeDomainData(buf);
    const p = pitchFrame(buf, ctx.sampleRate, { minRms });
    onFrame?.({ hz: p && p.clarity > 0.8 ? p.hz : null });
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return {
    stop() {
      stopped = true; cancelAnimationFrame(raf);
      src.disconnect(); ctx.close(); stream.getTracks().forEach((t) => t.stop());
    },
  };
}
