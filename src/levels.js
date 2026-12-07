import { LEVEL_TYPES as T } from './levelSchema.js';
import { PITCH_GLIDE_STEPS } from '../recognition/pitchGlideLevels.js';

/**
 * Starter curriculum. These are illustrative STARTING POINTS for a clinician to
 * adjust per child — they are not normative data and not clinical targets.
 * Run every entry through validateLevel() before use.
 */
export const STARTER_LEVELS = [
  // 1. Voice on / off, easiest cause-and-effect
  { id: 'sv-a-1', type: T.SUSTAINED_VOICING, sound: 'a', targetDurationSec: 1, label: 'Say "aaa"' },
  { id: 'sv-m-2', type: T.SUSTAINED_VOICING, sound: 'm', targetDurationSec: 2, label: 'Hum "mmm"' },
  { id: 'sv-a-3', type: T.SUSTAINED_VOICING, sound: 'a', targetDurationSec: 3, label: 'Long "aaa"' },

  // 2. Single syllables, bilabial first (start with 1 rep, ramp up)
  { id: 'cv-ba-3', type: T.CV_SYLLABLE, syllable: 'ba', reps: 1, requireMannerMatch: true, label: '"ba" once' },
  { id: 'cv-ma-3', type: T.CV_SYLLABLE, syllable: 'ma', reps: 2, requireMannerMatch: true, label: '"ma" two times' },
  { id: 'cv-pa-3', type: T.CV_SYLLABLE, syllable: 'pa', reps: 1, votBoundaryMs: 16, requireMannerMatch: true, label: '"pa" once' },

  // 3. Repetition
  { id: 'tr-ba-5', type: T.SYLLABLE_TRAIN, syllable: 'ba', minSyllables: 5, durationSec: 5, label: '"ba ba ba ba ba"' },
  { id: 'tr-ma-5', type: T.SYLLABLE_TRAIN, syllable: 'ma', minSyllables: 5, durationSec: 5, label: '"ma ma ma ma ma"' },

  // 4. Pitch and loudness control
  ...PITCH_GLIDE_STEPS.map((s) => ({ ...s, type: T.PITCH_GLIDE })),
  { id: 'lr-up-6', type: T.LOUDNESS_RAMP, direction: 'up', minRangeDb: 6, label: 'Grow the sound' },
  { id: 'lr-down-6', type: T.LOUDNESS_RAMP, direction: 'down', minRangeDb: 6, label: 'Shrink the sound' },
];
