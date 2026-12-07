// Step-by-step ladder. minRangeSemitones is the fallback value your schema/scorer needs;
// the live engine rescales each step to the child's own range using `target`.
// Keep ids pg-up-4 / pg-down-4 so existing saved progress still lines up.
const step = (id, label, direction, fraction, minSt, maxSt) => ({
  id, label, direction,
  minRangeSemitones: minSt,
  target: { type: 'pitch', direction, fraction, minSt, maxSt },
});

export const PITCH_GLIDE_STEPS = [
  step('pg-up-1', 'Tiny slide up', 'up', 0.15, 1, 2),
  step('pg-down-1', 'Tiny slide down', 'down', 0.15, 1, 2),
  step('pg-up-2', 'Little slide up', 'up', 0.25, 2, 4),
  step('pg-down-2', 'Little slide down', 'down', 0.25, 2, 4),
  step('pg-up-3', 'Bigger slide up', 'up', 0.4, 3, 6),
  step('pg-down-3', 'Bigger slide down', 'down', 0.4, 3, 6),
  step('pg-up-4', 'Big slide up', 'up', 0.6, 4, 8),
  step('pg-down-4', 'Big slide down', 'down', 0.6, 4, 8),
];
