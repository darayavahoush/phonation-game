# SoundSprout — Pediatric Speech & Phonation Game

Interactive browser speech-practice game for children, built on a real-time 16 kHz acoustic DSP engine paired with Azure Speech Pronunciation Assessment for consonant discrimination and an opt-in teacher-labeled retraining pipeline.

## Architecture

```
Microphone (16 kHz)
  └─► src/PhonationEngine.js ──► src/PhonationAnalyzer.js ──► live wave + target feedback (~100 Hz)
                                   │
                                   ├── Sustained vowels / pitch / loudness / rhythm ──► 0 ms local F1, YIN pitch, & envelope scoring
                                   └── CV syllables (pa, ba, ma, ta, da, ka…) ─────────► /api/score (Azure Pronunciation Assessment, en-US IPA)
                                                                                          └─► [opt-in consent] Azure Blob Storage (phonation-retrain)
```

### Level Types

| Type | Activity | How It Is Scored |
| :--- | :--- | :--- |
| `sustained_voicing` | Hold `/a/`, `/m/`, `/o/` | Local MPT duration, SNR, pitch steadiness, and `F1` formant check (`aaa` vs `ooo`) |
| `cv_syllable` | Pop syllables (`pa`, `ba`, `ma`, `ta`, `da`, `ka`) | Progressive reps (starts at 1 rep and ramps up) + `/api/score` Azure IPA phoneme accuracy & `NBestPhonemes` |
| `syllable_train` | Steady rhythmic repetitions (`ba ba ba…`) | Syllable count, rate (syll/s), inter-onset CV, and manner check |
| `pitch_glide` | Slide voice up / down | F0 range in semitones via YIN + monotonicity |
| `loudness_ramp` | Grow / shrink loudness | Relative dBFS change + monotonicity |

### Features in the Studio UI (`standalone/` + `ui/studio/`)
- **Level Cards & Quest Map**: Illustrated realm cards, progressive level unlocking, **Next level →** flow on pass, and real-time voice wave matched to the target sound shape.
- **Indian-English & Hindi Audio Demos**: Pre-synthesized `en-IN-NeerjaNeural` prompts with true unaspirated phoneme realizations (`standalone/public/audio/demos/`).
- **Storybook Companions**: Illustrated companion avatars (`Lumi`, `Ember`, `Stardust`, `Merlo`, `Fizz` in `standalone/public/companions/`).
- **Opt-In Retraining Collection**: Caregiver/clinician Settings toggle (*off by default*) saves anonymized 1–3 s WAVs + Azure teacher labels to private Azure Blob Storage (`phonation-retrain`), synced and fine-tuned in batches with `training/sync_and_retrain.py`.

## Project Layout

```
.
├── index.js                 # Public ESM entry point re-exporting core engine & helpers
├── package.json             # Workspace scripts (test, setup, dev, build)
├── render.yaml              # Render deployment config
├── types.d.ts               # TypeScript declarations
├── src/                     # Core DSP & trial engine (DOM-free, tested in Node)
│   ├── PhonationEngine.js   # Browser getUserMedia + AudioWorklet capture
│   ├── PhonationAnalyzer.js # Calibration, noise tracker, live biofeedback state
│   ├── FeatureExtractor.js  # Frame extraction, clipping checks, gate margins
│   ├── analysis.js          # Syllable nuclei, onset burst, VOT heuristics
│   ├── scoring.js           # Per-level-type scoring & quality reliability flags
│   ├── dsp.js               # YIN pitch tracker, FFT, decimator, stats
│   ├── noiseFloor.js        # Background noise estimation
│   ├── levelSchema.js       # Level specs & schema validation
│   ├── levels.js            # Starter curriculum (starts at 1 rep, ramps up)
│   ├── phonation-worklet.js # AudioWorklet processor
│   └── workletSource.js     # Inline worklet string (tested against drift)
├── ui/
│   ├── studio/              # SoundSprout React UI (Level Cards, Quest Map, Companions, VoiceStage)
│   └── live/                # Live pitch/formant visual meters
├── standalone/              # Vite standalone web app & Vercel serverless API
│   ├── api/score.mjs        # Azure Speech Pronunciation Assessment + opt-in blob logger
│   └── public/              # Compressed storybook illustrations, companions, & en-IN audio demos
├── recognition/             # ServerRecognizer adapter, formant tracker, voicing cues, ONNX CTC
├── training/                # Wav2Vec2 fine-tuning, TTS dataset scripts, sync_and_retrain.py
├── tts/                     # Indian-accent demo voice line generators
├── docs/                    # Architecture notes (LIVE_TARGETS_README.md)
├── __tests__/               # 109 unit tests across DSP, clipping, noise floor, recognition
├── report/                  # De-identified session summary helpers
├── denoise/                 # Optional RNNoise hook
└── validation/              # Offline evaluation against Praat & recorded sets
```

## Quick Start

```bash
# Install UI dependencies
npm run setup

# Run all 109 core DSP & recognition unit tests
npm test

# Run Vite dev server locally
npm run dev

# Build production bundle
npm run build
```

### Environment Variables (Vercel / Server)
- `VITE_SCORER_URL=/api` in `standalone/.env.local` routes `/api/score` to `standalone/api/score.mjs`.
- `AZURE_SPEECH_KEY` & `AZURE_SPEECH_REGION` (`centralindia`) configure Azure Pronunciation Assessment server-side.
- `AZURE_RETRAIN_SAS_URL` enables writing opt-in anonymized `.wav` + `.json` teacher-labeled pairs to Azure Blob Storage.

### Batch Retraining Workflow
```bash
# Sync opted-in real Indian voice clips and run batch fine-tuning (>= 20 clips)
python training/sync_and_retrain.py --sync-only   # inspect downloaded clips & extra_real.csv
python training/sync_and_retrain.py               # fine-tune training/finetune.py with real data
```
