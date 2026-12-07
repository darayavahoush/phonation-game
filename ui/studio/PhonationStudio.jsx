import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PhonationEngine, STARTER_LEVELS } from '../../index.js'
import { MockEngine } from './mockEngine.js'
import { adapt, TYPE_LABEL, levelList, levelTitle, levelPrompt, levelSay, levelGoalMs, silenceEndMs, levelChips } from './engineAdapter.js'
import VoiceStage from './VoiceStage.jsx'
import Clinician from './Clinician.jsx'
import Face from './Face.jsx'
import WorldMap from './WorldMap.jsx'
import Scene from './Scene.jsx'
import { analyzeFrame } from '../../recognition/formantTracker.js'
import { REALM_STORY, AVATARS, WORLDS, SOUNDS, MODES, QUESTS, CAST, SURPRISES, makeLevel, cleanSound, chapterLevel } from './worlds.js'
import './studio.css'

const WORLD_IMG = {
  volcano: '/illustrations/volcano.jpg',
  sea: '/illustrations/sea.jpg',
  clouds: '/illustrations/clouds.jpg',
  forest: '/illustrations/forest.jpg',
  cave: '/illustrations/cave.jpg',
}
const WORLD_KEYS = ['volcano', 'sea', 'clouds', 'forest', 'cave']

const SvgSpeaker = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: '4px' }}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
)

const SvgPlay = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: '4px' }}>
    <polygon points="6 4 20 12 6 20 6 4" />
  </svg>
)

const SvgReplay = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </svg>
)

const SvgCards = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
  </svg>
)

function checkSustainedVowel(audio, sampleRate, targetSound) {
  if (!audio || audio.length < sampleRate * 0.3) return { ok: true }
  const target = String(targetSound || '').toLowerCase()[0]
  if (!['a', 'o', 'm'].includes(target)) return { ok: true }
  const winLen = Math.max(256, Math.round(sampleRate * 0.035))
  const start = Math.floor(audio.length * 0.2)
  const end = Math.floor(audio.length * 0.8) - winLen
  if (end <= start) return { ok: true }
  const f1s = []
  const step = Math.max(winLen, Math.floor((end - start) / 12))
  for (let i = start; i <= end; i += step) {
    const res = analyzeFrame(audio.subarray(i, i + winLen), sampleRate, { minRms: 0.015 })
    if (res && res.f1 != null) f1s.push(res.f1)
  }
  if (f1s.length < 2) return { ok: true }
  f1s.sort((a, b) => a - b)
  const medianF1 = f1s[Math.floor(f1s.length / 2)]
  if (target === 'a' && medianF1 < 540) {
    return { ok: false, reason: 'That sounded rounded or closed (like “ooo” or “mmm”) instead of an open “aaa”. Open your mouth wide for “aaah”!' }
  }
  if (target === 'o' && medianF1 > 650) {
    return { ok: false, reason: 'That sounded wide open like “aaa”. Round your lips into an “ooo” shape!' }
  }
  if (target === 'm' && medianF1 > 520) {
    return { ok: false, reason: 'Keep your lips gently closed to hum “mmm”!' }
  }
  return { ok: true }
}

const HOWTO = {
  sustained_voicing: ['Take a big breath.', 'Say the sound and keep it going, like a long train.', 'Fill the ring all the way round!'],
  cv_syllable: ['Take a breath.', 'Say the sound short, then stop and rest.', 'Every pop lights up a dot!'],
  syllable_train: ['Take a breath.', 'Say it again and again, like a drum.', 'Keep it nice and steady.'],
  pitch_glide: ['Start with a low voice.', 'Slide up high, like a slide at the park.', 'Watch the glowing line follow you!'],
  loudness_ramp: ['Make a small, soft sound.', 'Make it a bit bigger, like blowing up a balloon.', 'Lumi grows as your sound grows!'],
  default: ['Take a big breath.', 'Make your sound.', 'Watch Lumi glow!'],
}
// What to tell the child, by the engine's own quality flag (first match wins). Wrong advice is worse than none:
// clipping means TOO loud, so "move closer" would make it worse.
const KID_ADVICE = [
  ['clipping', 'Wow, that was super loud! Try a little softer, or sit a bit further from the microphone.'],
  ['high_noise', 'The room is a bit noisy. Try somewhere quieter.'],
  ['low_snr', 'That one was a bit quiet for me. Try a little louder, or move closer to the microphone.'],
  ['no_voicing', 'I didn’t hear a sound that time. Take a breath and say it a little louder.'],
  ['not_calibrated', 'Let’s listen to the room again first.'],
  ['capture_processing', 'This microphone is changing the sound. A grown-up can try another microphone or browser.'],
]
const WHY = { clipping: 'Microphone is too loud (clipping)', low_snr: 'Voice is weak compared with room noise', high_noise: 'Room is noisy', no_voicing: 'No voicing detected', not_calibrated: 'Room noise was not measured', capture_processing: 'Device applied noise, echo or gain processing' }
const adviceFor = (q) => { const f = q?.flags || []; const hit = KID_ADVICE.find(([k]) => f.includes(k)); return hit ? { text: hit[1], why: f.map((k) => WHY[k] ?? k).join(' · ') } : { text: 'Try somewhere quiet, or say it a little louder.', why: f.length ? f.join(' · ') : 'The capture was marked unreliable' } }
const DEMO_KEYS = new Set([
  'howto', 'sv-a-1', 'sv-m-2', 'sv-a-3',
  'cv-pa-1', 'cv-pa-2', 'cv-ba-1', 'cv-ma-2',
  'cv-ba-3', 'cv-ma-3', 'cv-pa-3', 'cv-da-3', 'cv-ta-3', 'cv-ka-3',
  'tr-ba-3', 'tr-ma-3', 'tr-ba-5', 'tr-ma-5', 'lr-up-6', 'lr-down-6', 'pg-up', 'pg-down',
])

function demoUrlFor(levelOrKey) {
  if (typeof levelOrKey === 'string' && DEMO_KEYS.has(levelOrKey)) return `/audio/demos/${levelOrKey}.mp3`
  if (!levelOrKey || typeof levelOrKey !== 'object') return null
  if (levelOrKey.type === 'cv_syllable' && levelOrKey.syllable) {
    const exact = `cv-${levelOrKey.syllable}-${levelOrKey.reps || 1}`
    if (DEMO_KEYS.has(exact)) return `/audio/demos/${exact}.mp3`
    const fb = `cv-${levelOrKey.syllable}-3`
    if (DEMO_KEYS.has(fb)) return `/audio/demos/${fb}.mp3`
  }
  if (levelOrKey.type === 'syllable_train' && levelOrKey.syllable) {
    const exact = `tr-${levelOrKey.syllable}-${(levelOrKey.minSyllables || 3) <= 3 ? 3 : 5}`
    if (DEMO_KEYS.has(exact)) return `/audio/demos/${exact}.mp3`
    const fb = `tr-${levelOrKey.syllable}-5`
    if (DEMO_KEYS.has(fb)) return `/audio/demos/${fb}.mp3`
  }
  if (DEMO_KEYS.has(levelOrKey.id)) return `/audio/demos/${levelOrKey.id}.mp3`
  if (levelOrKey.type === 'pitch_glide') return `/audio/demos/pg-${levelOrKey.direction === 'down' ? 'down' : 'up'}.mp3`
  if (levelOrKey.type === 'loudness_ramp') return `/audio/demos/lr-${levelOrKey.direction === 'down' ? 'down' : 'up'}-6.mp3`
  if (levelOrKey.type === 'sustained_voicing' && levelOrKey.sound) {
    const k = levelOrKey.sound === 'm' ? 'sv-m-2' : 'sv-a-1'
    return `/audio/demos/${k}.mp3`
  }
  return null
}

let activeAudio = null
function stopAudio() {
  if (activeAudio) {
    try { activeAudio.pause(); activeAudio.currentTime = 0 } catch {}
    activeAudio = null
  }
  try { speechSynthesis.cancel() } catch {}
}

function playClip(url, onEnded, onErrorFallback = null) {
  stopAudio()
  if (!url) { onEnded?.(); return }
  const a = new Audio(url)
  activeAudio = a
  a.onended = () => { if (activeAudio === a) activeAudio = null; onEnded?.() }
  a.onerror = () => {
    if (activeAudio === a) activeAudio = null
    if (onErrorFallback) onErrorFallback(); else onEnded?.()
  }
  a.play().catch(() => {
    if (activeAudio === a) activeAudio = null
    if (onErrorFallback) onErrorFallback(); else onEnded?.()
  })
}

const say = (t, key = null, onEnded = null) => {
  const url = demoUrlFor(key)
  if (url) { playClip(url, onEnded); return }
  const cleanText = String(t || '').replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleanText) { onEnded?.(); return }
  const speakWeb = () => {
    try {
      stopAudio()
      const u = new SpeechSynthesisUtterance(cleanText)
      u.lang = 'en-IN'
      const voices = speechSynthesis.getVoices?.() || []
      const inVoice = voices.find((v) => /en[-_]IN/i.test(v.lang))
      if (inVoice) u.voice = inVoice
      u.onend = () => onEnded?.()
      u.onerror = () => onEnded?.()
      speechSynthesis.speak(u)
    } catch { onEnded?.() }
  }
  playClip(`/api/tts?text=${encodeURIComponent(cleanText)}`, onEnded, speakWeb)
}
const GAIN = { soft: 0.6, normal: 1, strong: 1.5 }
const MAX_TRIAL_MS = 30000
const demo = () => new URLSearchParams(location.search).has('demo')

async function defaultRecognizer() {
  const m = await import('../../index.js')
  const k = Object.keys(m).find((n) => /^create.*recogni[sz]er$/i.test(n))
  if (!k) throw new Error('No create…Recognizer export found in phonation/index.js')
  return m[k]()
}

export default function PhonationStudio({ engineFactory, levels = STARTER_LEVELS, recognizerFactory = defaultRecognizer, denoiser, onResult, serverCheck = false }) {
  const [stage, setStage] = useState('welcome') // welcome | calibrating | menu | play | result
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState(null)
  const [capture, setCapture] = useState(null)
  const [calWarn, setCalWarn] = useState([])
  const [level, setLevel] = useState(null)
  const [heard, setHeard] = useState(false)
  const [tally, setTally] = useState(0)
  const [result, setResult] = useState(null)
  const [count, setCount] = useState(null)
  const [label, setLabel] = useState('')
  const [nudge, setNudge] = useState(false)
  const [seenHow, setSeenHow] = useState(false)
  const [nextIdx, setNextIdx] = useState(() => Math.max(0, levelList(levels).findIndex((l) => l.type === 'cv_syllable'))) // start on a real syllable // Lumi's suggestion: moves on after each reliable pass; nothing is stored
  const [showAll, setShowAll] = useState(false)
  const [avatarId, setAvatarId] = useState('lumi')
  const [tab, setTab] = useState('quests') // quests | sounds | friends
  const [run, setRun] = useState(null) // { quest, i, twisted } while on a story; session only, nothing is stored
  const [sound, setSound] = useState('ba')
  const [mode, setMode] = useState('pop')
  const [outfit, setOutfit] = useState(null)
  const [prizes, setPrizes] = useState([])
  const [toast, setToast] = useState(null)
  const [plays, setPlays] = useState(0)
  const [scene, setScene] = useState(null)
  const [prog, setProg] = useState(0) // chapters finished this session (nothing is stored)
  const [starsWon, setStarsWon] = useState([])
  const avatar = AVATARS.find((a) => a.id === avatarId) || AVATARS[0]
  const worldId = run ? run.quest.world : Object.keys(WORLDS)[plays % Object.keys(WORLDS).length]
  const world = WORLDS[worldId]
  const [set, setSet] = useState({ gain: 'normal', clinician: false, recog: !!serverCheck, denoise: false, openAll: false, contribute: false })
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])

  useEffect(() => { window.scrollTo?.(0, 0) }, [stage]) // new screen starts at the top (phones keep the menu's scroll otherwise)

  const A = useRef(null)
  const trial = useRef({ t0: 0, last: 0, heard: false })
  const recog = useRef(null)
  const onResultRef = useRef(onResult); onResultRef.current = onResult

  useEffect(() => () => A.current?.stop(), []) // always release the mic: browser recording indicator must go off
  const list = useMemo(() => levelList(levels), [levels])
  const groups = useMemo(() => list.reduce((m, l) => ((m[l.type] ||= []).push(l), m), {}), [list])

  const begin = async () => {
    if (busy) return
    setBusy(true); setNotice(null)
    try {
      const engine = engineFactory ? engineFactory() : demo() ? new MockEngine() : new PhonationEngine()
      A.current = adapt(engine)
      if (set.recog && !recog.current) {
        recognizerFactory().then((r) => { recog.current = r; return r?.ready?.() }).catch(() => {})
      }
      try { new Audio('/audio/pg/yay.mp3').load(); new Audio('/audio/pg/again.mp3').load() } catch {}
      const cs = await A.current.start()
      setCapture(cs); setStage('calibrating')
      const cal = await A.current.calibrate(1500)
      setCalWarn(cal?.warnings || []); setStage('howto')
    } catch (e) {
      setNotice({ kind: 'warn', text: e?.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in your browser’s address bar, then press Start again.' : `Could not start the microphone: ${e?.message ?? e}` })
      setStage('welcome')
    } finally { setBusy(false) }
  }

  const recalibrate = async () => {
    setStage('calibrating')
    const cal = await A.current.calibrate(1500)
    setCalWarn(cal?.warnings || []); setStage('menu')
  }

  const choose = (l, name) => { setRun(null); setLevel(l); setLabel(name ?? levelTitle(l)); setResult(null); setNotice(null); setCount(null); setStage('ready') }

  const startChapter = (quest, i, twisted = false) => {
    const ch = quest.chapters[i], l = chapterLevel(ch, twisted, quest, i)
    if (!l) return
    const lines = []
    if (i === 0) (REALM_STORY[QUESTS.indexOf(quest)]?.intro || []).forEach((t) => lines.push({ who: 'narr', text: t }))
    if (twisted && ch.twist) lines.push({ who: 'narr', tag: 'twist', text: ch.twist })
    lines.push({ who: ch.who, text: ch.text })
    setRun({ quest, i, twisted }); setLevel(l); setLabel(`Chapter ${QUESTS.indexOf(quest) * 5 + i + 1} of ${QUESTS.length * 5}`); setResult(null); setNotice(null); setCount(null)
    setScene({ lines }); setStage('scene')
  }
  const startFromMap = (k) => {
    const q = QUESTS[Math.floor(k / 5)], c = k % 5
    const ch = q.chapters[c], l = chapterLevel(ch, !!ch.twist, q, c)
    if (!l) return
    setRun({ quest: q, i: c, twisted: !!ch.twist })
    setLabel(`Chapter ${k + 1} of ${QUESTS.length * 5}`)
    startWithDemo(l)
  }
  const startFree = () => { const l = makeLevel(sound, mode); if (l) choose(l, `“${cleanSound(sound)}”`) }
  const afterPass = () => { // surprise gift on about every other pass
    if (Math.random() < 0.55) { const g = SURPRISES[Math.floor(Math.random() * SURPRISES.length)]; setOutfit(g.gift); setToast(g); setTimeout(() => setToast(null), 3800) }
  }
  const nextChapter = () => {
    const { quest, i } = run
    const idx = QUESTS.indexOf(quest) * 5 + i
    setProg((p) => Math.max(p, idx + 1)); setStarsWon((a) => { const c = [...a]; c[idx] = Math.max(c[idx] || 0, result?.stars || 1); return c })
    if (i + 1 >= quest.chapters.length) { setPrizes((p) => (p.includes(quest.prize.icon) ? p : [...p, quest.prize.icon])); setStage('finale'); return }
    const nx = quest.chapters[i + 1]; startChapter(quest, i + 1, !!nx.twist)
  }

  useEffect(() => {
    if (count === null) return
    const t = setTimeout(() => { if (count === 0) { setCount(null); play(level) } else setCount((c) => c - 1) }, count === 0 ? 600 : 900)
    return () => clearTimeout(t)
  }, [count]) // eslint-disable-line react-hooks/exhaustive-deps

  const play = useCallback((l) => {
    stopAudio()
    setChecking(false)
    setLevel(l); setResult(null); setHeard(false); setTally(0); setNotice(null); setNudge(false)
    trial.current = { t0: performance.now(), last: performance.now(), heard: false, nudged: false }
    A.current.begin(l, { captureAudio: set.recog || l.type === 'sustained_voicing' })
    setStage('play')
  }, [set.recog])

  const startWithDemo = useCallback((l) => {
    setLevel(l); setResult(null); setNotice(null)
    setStage('demo')
    const prompt = levelPrompt(l)
    say(prompt, l, () => {
      setStage((cur) => {
        if (cur === 'demo') setTimeout(() => play(l), 150)
        return cur
      })
    })
  }, [play])

  const finish = useCallback(async () => {
    if (trial.current.done) return
    trial.current.done = true
    setChecking(true)
    try {
      let r
      if (level?.type === 'sustained_voicing') {
        const out = A.current.endWithAudio()
        r = out.result
        if (r.passed && out.audio) {
          const vchk = checkSustainedVowel(out.audio, out.sampleRate, level.sound || level.syllable)
          if (!vchk.ok) {
            r.passed = false
            r.stars = Math.min(r.stars ?? 1, 1)
            r.mismatchReason = vchk.reason
          }
        }
      } else if (set.recog) {
        try {
          if (!recog.current) { recog.current = await recognizerFactory() }
          let rec = recog.current
          if (rec && 'contribute' in rec) rec.contribute = !!set.contribute
          if (set.denoise && denoiser) { const { withDenoise } = await denoiser(); rec = withDenoise(rec) }
          r = await A.current.end(rec)
        } catch {
          r = await A.current.end()
        }
      } else r = await A.current.end()
      if (
        r.recognition?.ok &&
        (
          r.recognition?.consonant?.verdict === 'competitor_dominant' ||
          (r.recognition?.consonant && r.recognition.consonant.competitorPeak > r.recognition.consonant.targetPeak + 0.05) ||
          (level?.type === 'sustained_voicing' && r.recognition?.vowel?.verdict === 'competitor_dominant')
        )
      ) {
        r.passed = false
        r.stars = Math.min(r.stars ?? 1, 1)
        r.mismatchReason = `I heard “${r.recognition.heard}” instead of “${level.syllable || level.sound}”.`
      } else if (
        r.recognition?.ok &&
        (level?.type === 'cv_syllable' || level?.type === 'syllable_train') &&
        (r.metrics?.syllableCount ?? 0) >= Math.max(1, ((level.reps ?? level.minSyllables ?? 1) - 1)) &&
        r.recognition?.consonant &&
        r.recognition.consonant.targetPeak >= r.recognition.consonant.competitorPeak - 0.02
      ) {
        r.passed = true
        r.stars = 3
        r.mismatchReason = null
      }
      if (r.passed) {
        if (run) {
          const idx = QUESTS.indexOf(run.quest) * 5 + run.i
          if (idx >= 0) {
            setProg((p) => Math.max(p, idx + 1))
            setStarsWon((a) => { const c = [...a]; c[idx] = Math.max(c[idx] || 0, r.stars || 1); return c })
          }
        } else {
          const idx = list.findIndex((x) => x === level || (x.id && x.id === level?.id))
          if (idx >= 0) {
            setProg((p) => Math.max(p, idx + 1))
            setStarsWon((a) => { const c = [...a]; c[idx] = Math.max(c[idx] || 0, r.stars || 1); return c })
          }
        }
        setNextIdx((i) => (i + 1) % Math.max(list.length, 1)); afterPass()
      }
      setPlays((n) => n + 1)
      setResult(r); setStage('result'); onResultRef.current?.(r, level)
      playClip(r.passed ? '/audio/pg/yay.mp3' : '/audio/pg/again.mp3')
    } catch (e) {
      setNotice({ kind: 'warn', text: `That try could not be scored: ${e?.message ?? e}` }); setStage('menu')
    } finally {
      setChecking(false)
    }
  }, [set.recog, set.denoise, recognizerFactory, denoiser, level, run, list])

  // trial end rules + hidden-tab abort (rAF pauses in background tabs, so a trial would overrun)
  useEffect(() => {
    if (stage !== 'play') return
    const id = setInterval(() => {
      const T = trial.current, now = performance.now(), v = A.current.read()
      if (!T.heard && !T.nudged && now - T.t0 > 5000) { T.nudged = true; setNudge(true) }
      if (v.voiced) { T.last = now; if (!T.heard) { T.heard = true; setHeard(true) } }
      if ((T.heard && now - T.last > silenceEndMs(level)) || now - T.t0 > MAX_TRIAL_MS) finish()
    }, 100)
    const hide = () => { if (document.hidden) { clearInterval(id); trial.current.done = true; A.current.end().catch(() => {}); setNotice({ kind: 'info', text: 'Paused because the tab was hidden. Pick a level to try again.' }); setStage('menu') } }
    document.addEventListener('visibilitychange', hide)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', hide) }
  }, [stage, level, finish])

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ level: { id: level.id, type: level.type, target: level.target }, result, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' })
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `phonation-${level.id ?? level.type}.json` })
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const goal = stage === 'play' && level && (level.type === 'sustained_voicing') ? levelGoalMs(level) : null
  const reps = level?.reps
  const processing = capture && (capture.autoGainControl || capture.noiseSuppression || capture.echoCancellation)
  const recognition = result?.recognition ?? result?.recognizer ?? null

  return (
    <div className="st-root" data-stage={stage} data-world={worldId} style={{ background: `linear-gradient(180deg, ${world.sky[0]} 0%, ${world.sky[1]} 50%, ${world.sky[2]} 100%)`, '--av0': `rgb(${avatar.glow})`, '--av1': `rgb(${avatar.body})` }}>
      {toast && <div className="st-toast" role="status">{toast.text}</div>}
      <header className="st-top">
        <h1>SoundSprout</h1>
        {stage !== 'welcome' && (
          <details className="st-settings">
            <summary>Settings</summary>
            <div>
              <fieldset><legend>How strongly the lantern reacts</legend>
                {Object.keys(GAIN).map((g) => <label key={g}><input type="radio" name="gain" checked={set.gain === g} onChange={() => setSet({ ...set, gain: g })} />{g[0].toUpperCase() + g.slice(1)}</label>)}
              </fieldset>
              <label><input type="checkbox" checked={set.openAll} onChange={(e) => setSet({ ...set, openAll: e.target.checked })} />Open all realms on the map <small>(for grown-ups: skip the fog)</small></label>
              <label><input type="checkbox" checked={set.clinician} onChange={(e) => setSet({ ...set, clinician: e.target.checked })} />Clinician view <small>(display only, not access-controlled)</small></label>
              <label><input type="checkbox" checked={set.recog} onChange={(e) => setSet({ ...set, recog: e.target.checked })} />{serverCheck ? <>Server sound check <small>(experimental; a short recording is sent to our server, scored, and not kept)</small></> : <>On-device sound check <small>(experimental; a short clip is held in memory until the try is scored)</small></>}</label>
              {denoiser && <label className={set.recog ? '' : 'off'}><input type="checkbox" disabled={!set.recog} checked={set.denoise} onChange={(e) => setSet({ ...set, denoise: e.target.checked })} />Reduce room noise for the sound check only <small>(your loudness and pitch results always use the original sound)</small></label>}
              {serverCheck && <label className={set.recog ? '' : 'off'}><input type="checkbox" disabled={!set.recog} checked={set.contribute} onChange={(e) => setSet({ ...set, contribute: e.target.checked })} />Help improve Indian voice scoring <small>(saves anonymous 2 s clips + labels for retraining; no names or IDs)</small></label>}
            </div>
          </details>
        )}
      </header>

      {notice && <p role="status" className={`st-notice ${notice.kind}`}>{notice.text}</p>}

      {stage === 'welcome' && (
        <main className="st-welcome">
          <div className="st-idle" aria-hidden="true"><Face /></div>
          <h2>Hi! I’m {avatar.name}.</h2>
          <p>Pick a level card, say the sound out loud, and watch your companion glow. Find a quiet spot first.</p>
          <p className="st-fine">{set.recog && serverCheck ? "While the sound check is switched on, a short recording of each try is sent to our server to check the sound, and it is not kept. Otherwise your voice is never recorded or sent anywhere." : "Your voice is never recorded or sent anywhere. Only loudness and pitch measurements are used."}</p>
          <button className="st-btn" onClick={begin} disabled={busy}>{busy ? 'Starting…' : 'Start Playing'}</button>
        </main>
      )}

      {stage === 'calibrating' && (
        <main className="st-welcome"><div className="st-idle" aria-hidden="true"><Face /></div><h2>Shh. {avatar.name} is listening to the room.</h2><p>Stay quiet for a moment.</p></main>
      )}

      {stage === 'howto' && (
        <main className="st-howto">
          <div className="st-orb" aria-hidden="true"><Face /></div>
          <h2>How to play</h2>
          <ol className="st-big3">
            {['Take a big breath', 'Say the sound shown on the card', 'Watch the magic! Clear, steady sounds earn 3 stars.'].map((t, i) => <li key={i}><b>{i + 1}</b><span>{t}</span></li>)}
          </ol>
          <p className="st-fine">Take your time — every try helps you improve.</p>
          <div className="st-actions"><button className="st-btn big" onClick={() => { stopAudio(); setSeenHow(true); setStage('menu') }}>See Level Cards</button><button className="st-btn ghost" onClick={() => say('Take a big breath. Say the sound shown on the card. Clear, steady sounds earn three stars.', 'howto')}><SvgSpeaker />Hear it</button></div>
        </main>
      )}

      {stage === 'ready' && level && (
        <main className="st-ready">
          <div className="st-orb" aria-hidden="true"><img className="st-orb-img" src={`/companions/${avatar.id}.jpg`} alt="" /></div>
          <div className="st-readycard">
            {levelSay(level) && <div className="st-say" aria-hidden="true">{levelSay(level)}</div>}
            <h2>{label || levelTitle(level)}</h2>
            {run && <p className="st-from">{(CAST[run.quest.chapters[run.i].who] || CAST.narr).name} is counting on you</p>}
            <p className="st-lead">{levelPrompt(level)}</p>
            <ol className="st-steps">{(HOWTO[level.type] || HOWTO.default).map((s, i) => <li key={i}><b>{i + 1}</b>{s}</li>)}</ol>
            {count === null
              ? <div className="st-actions"><button className="st-btn big" onClick={() => setCount(3)}>I’m ready!</button><button className="st-btn ghost" onClick={() => say(`${levelPrompt(level)} ${(HOWTO[level.type] || HOWTO.default).join(' ')}`, level)}><SvgSpeaker />Hear it</button><button className="st-link" onClick={() => { setRun(null); setStage('menu') }}>Back</button></div>
              : <div className="st-count" role="status" aria-live="assertive" key={count}>{count === 0 ? 'Go!' : count}</div>}
          </div>
        </main>
      )}

      {stage === 'scene' && scene && (
        <Scene
          lines={scene.lines}
          cast={CAST}
          reduced={reduced}
          world={world}
          worldImg={WORLD_IMG[run?.quest?.world || worldId]}
          avatarImg={`/companions/${avatar.id}.jpg`}
          avatarName={avatar.name}
          onSpeak={say}
          onDone={() => { setScene(null); startWithDemo(level) }}
        />
      )}

      {stage === 'menu' && (
        <main className="st-menu">
          <h2 className="st-menuhead">Pick a level card</h2>
          {processing && <p className="st-notice warn" role="alert">This device is changing the sound (noise, echo or volume processing). The game still works; for clinician-grade readings, a grown-up can try another microphone or browser.</p>}
          {calWarn.includes('unstable_background') && <p className="st-notice warn">We heard sound while measuring the room, so quiet voices may be missed. <button className="st-link" onClick={recalibrate}>Measure the room again</button></p>}
          <nav className="st-tabs" aria-label="Choose what to do">
            {[['quests', 'Level Cards'], ['map', 'Quest Map'], ['sounds', 'Custom Sound'], ['friends', 'Companions']].map(([id, t]) => <button key={id} className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{t}</button>)}
          </nav>

          {tab === 'map' && (
            <WorldMap quests={QUESTS} prog={prog} stars={starsWon} openAll={set.openAll} avatar={avatar} reduced={reduced} onGo={startFromMap} />
          )}

          {tab === 'quests' && (
            <section className="st-level-cards" aria-label="Level cards">
              {list.map((l, idx) => {
                const wKey = WORLD_KEYS[idx % WORLD_KEYS.length]
                const target = levelSay(l) || levelTitle(l, idx, list.length)
                const earned = starsWon[idx] || 0
                return (
                  <article key={l.id || idx} className="st-lcard">
                    <div className="st-lcard-art">
                      <img src={WORLD_IMG[wKey]} alt="" loading="lazy" />
                      <span className="st-lcard-pill">{TYPE_LABEL[l.type] || 'Level'}</span>
                      {earned > 0 && (
                        <span className="st-lcard-stars" aria-label={`${earned} stars`}>
                          {'★'.repeat(earned)}
                        </span>
                      )}
                    </div>
                    <div className="st-lcard-body">
                      <div className="st-lcard-sound">{target}</div>
                      <h3>{levelTitle(l, idx, list.length)}</h3>
                      <p>{levelPrompt(l)}</p>
                      <button
                        className="st-btn"
                        onClick={() => {
                          setRun(null)
                          setLabel(levelTitle(l, idx, list.length))
                          startWithDemo(l)
                        }}
                      >
                        <SvgPlay />Play
                      </button>
                    </div>
                  </article>
                )
              })}
            </section>
          )}

          {tab === 'sounds' && <section className="st-sounds">
            <h2>Pick a sound, or type your own</h2>
            <div className="st-chipgrid" role="group" aria-label="Sounds">{SOUNDS.map((x) => <button key={x} className={sound === x ? 'on' : ''} aria-pressed={sound === x} onClick={() => setSound(x)}>{x}</button>)}</div>
            <label className="st-own">Or type your own <input value={sound} maxLength={6} onChange={(e) => setSound(cleanSound(e.target.value))} placeholder="e.g. bo" aria-label="Type your own sound" /></label>
            <div className="st-modes" role="group" aria-label="How to say it">{MODES.map((m) => <button key={m.id} className={mode === m.id ? 'on' : ''} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}><b>{m.label}</b><small>{m.hint}</small></button>)}</div>
            <div className="st-actions"><button className="st-btn big" disabled={!cleanSound(sound)} onClick={() => { const l = makeLevel(sound, mode); if (l) { setRun(null); setLabel(`“${cleanSound(sound)}”`); startWithDemo(l) } }}><SvgPlay />Play “{cleanSound(sound) || '…'}”</button></div>
          </section>}

          {tab === 'friends' && <div className="st-friends">{AVATARS.map((a) => (
            <button key={a.id} className={avatarId === a.id ? 'on' : ''} aria-pressed={avatarId === a.id} onClick={() => { setAvatarId(a.id); setOutfit(null) }}>
              <div className="st-friend-art"><img src={`/companions/${a.id}.jpg`} alt={a.name} loading="lazy" /></div><strong>{a.name}</strong><span>{a.kind}</span><small>{a.blurb}</small>
            </button>))}</div>}

          <div className="st-menufoot"><button className="st-link" onClick={() => setStage('howto')}>How to play</button><button className="st-link" onClick={recalibrate}>Measure the room again</button></div>
        </main>
      )}

      {stage === 'finale' && run && (
        <main className="st-howto">
          <div className="st-confetti" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 4.3 + 2) % 100}%`, animationDelay: `${(i % 8) * 0.2}s`, background: ['#FF9B54', '#FFD08A', '#2FB8A6', '#60A5FA', '#F0604A'][i % 5] }} />)}</div>
          <div className="st-orb" aria-hidden="true"><Face /><span className="st-hat">{run.quest.prize.icon}</span></div>
          <h2>Quest complete!</h2>
          <p className="st-lead st-outro">{REALM_STORY[QUESTS.indexOf(run.quest)]?.outro}</p>
          <p className="st-lead">You won the {run.quest.prize.name} {run.quest.prize.icon}</p>
          <div className="st-actions">{QUESTS[QUESTS.indexOf(run.quest) + 1] ? <button className="st-btn big" onClick={() => startChapter(QUESTS[QUESTS.indexOf(run.quest) + 1], 0)}>Next realm →</button> : <p className="st-lead">🎉 The whole saga is complete. You saved the kingdom!</p>}<button className="st-btn ghost" onClick={() => { setRun(null); setStage('menu') }}>Back to the map</button></div>
        </main>
      )}

      {stage === 'demo' && level && (
        <main className="st-ready">
          <div className="st-orb" aria-hidden="true"><img className="st-orb-img" src={`/companions/${avatar.id}.jpg`} alt="" /></div>
          <div className="st-readycard">
            {levelSay(level) && <div className={`st-say ${/\s/.test(levelSay(level)) ? 'multi' : ''}`} aria-hidden="true">{levelSay(level)}</div>}
            <h2>{label || levelTitle(level)}</h2>
            <p className="st-lead">{levelPrompt(level)}</p>
            <p className="st-coach">Listening to demo… Get ready to repeat!</p>
            <div className="st-actions">
              <button className="st-btn big" onClick={() => play(level)}>Start Mic Now</button>
              <button className="st-btn ghost" onClick={() => say(levelPrompt(level), level)}><SvgSpeaker />Hear Demo Again</button>
              <button className="st-link" onClick={() => { stopAudio(); setRun(null); setStage('menu') }}>Back</button>
            </div>
          </div>
        </main>
      )}

      {(stage === 'play' || stage === 'result') && level && (
        <main className="st-play">
          <VoiceStage read={A.current.read} active={stage === 'play' && !checking} goalMs={goal} glide={level.type === 'pitch_glide'} targetLabel={levelSay(level)} levelType={level.type} gain={GAIN[set.gain]} reduced={reduced} onOnset={() => setTally((n) => n + 1)} avatar={avatar} world={world} outfit={outfit} />
          <div className="st-copy" aria-live="polite">
            {stage === 'play' && <>
              {levelSay(level) && <div className={`st-say ${/\s/.test(levelSay(level)) ? 'multi' : ''}`} aria-hidden="true">{levelSay(level)}</div>}
              {run ? <p className="st-playstory">{run.quest.chapters[run.i].text.replace(/\*[^*]*\*/g, '').replace(/\s+/g, ' ').trim()}</p> : null}
              <h2>{levelPrompt(level)}</h2>
              {checking
                ? <div className="st-checking" role="status" aria-live="polite"><span className="st-checking-dots"><i /><i /><i /></span><span>Checking your sound…</span></div>
                : <p className="st-coach">{heard ? (goal ? 'Keep going! You’re doing it!' : 'Nice! I can hear you!') : 'Take a breath… then say it!'}</p>}
              {nudge && !heard && !checking && <p className="st-nudge">Try a little louder, or move closer to the microphone</p>}
              {reps && <div className="st-dots" aria-label={`${Math.min(tally, reps)} of ${reps}`}>{Array.from({ length: reps }, (_, i) => <i key={i} className={i < tally ? 'on' : ''} />)}</div>}
              <div className="st-actions">
                <button className="st-btn ghost" disabled={checking} onClick={() => say(levelPrompt(level), level)}><SvgSpeaker />Hear Demo</button>
                <button className="st-btn ghost" disabled={checking} onClick={finish}>{checking ? 'Checking…' : 'I’m done'}</button>
              </div>
            </>}
            {stage === 'result' && result && <>
              {result.passed && <div className="st-confetti" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ left: `${(i * 6.3 + 3) % 100}%`, animationDelay: `${(i % 6) * 0.25}s`, background: ['#FF9B54', '#FFD08A', '#2FB8A6', '#60A5FA', '#F0604A'][i % 5] }} />)}</div>}
              {(result.passed || result.quality?.reliable !== false) && <div className="st-stars" aria-label={`${result.stars ?? 0} of 3 stars`}>{[0, 1, 2].map((i) => <b key={i} className={i < (result.stars ?? 0) ? 'on' : ''}>★</b>)}</div>}
              <h2>{!result.passed && result.quality?.reliable === false ? 'Hmm, I couldn’t hear that one clearly.' : result.passed ? 'Lovely. You did it.' : 'Good try. Let’s go again.'}</h2>
              {result.mismatchReason && <p className="st-heardn">{result.mismatchReason}</p>}
              {!result.mismatchReason && level.type === 'cv_syllable' && !result.passed && result.metrics?.expectedManner && result.metrics.expectedManner !== 'other' && (result.metrics.mannerMatches ?? 0) < level.reps && (
                <p className="st-heardn">That sounded like a different sound (e.g. voiced “da/ba” vs soft air puff “pa”). Try saying “{level.syllable}” clearly!</p>
              )}
              {!result.mismatchReason && level.type === 'syllable_train' && !result.passed && result.metrics?.mannerOk === false && (
                <p className="st-heardn">That sounded like a different consonant (e.g. “pa” instead of “{level.syllable}”). Try saying “{level.syllable}” clearly!</p>
              )}
              {level.type === 'cv_syllable' && result.metrics?.syllableCount != null && <p className="st-heardn">{level.reps === 1 ? `Heard “${level.syllable}” (${result.metrics.syllableCount}×).` : `Heard ${result.metrics.syllableCount} of ${level.reps} “${level.syllable}”.`}</p>}
              {!result.passed && !result.mismatchReason && result.quality?.reliable === false && <><p>{adviceFor(result.quality).text}</p><p className="st-why">Why: {adviceFor(result.quality).why}{result.quality.noiseFloorDb != null && ` (room floor ${result.quality.noiseFloorDb} dB, your voice ${result.quality.snrDb ?? '–'} dB above it)`}</p></>}
              {(() => {
                const curIdx = list.findIndex((x) => x === level || (x.id && x.id === level?.id))
                const hasNextCard = !run && curIdx >= 0 && curIdx + 1 < list.length
                const canNext = result.passed && (!!run || hasNextCard)
                const goNext = () => {
                  if (run) { nextChapter(); return }
                  const nl = list[curIdx + 1]
                  setLabel(levelTitle(nl, curIdx + 1, list.length))
                  startWithDemo(nl)
                }
                return (
                  <div className="st-result-actions">
                    {canNext && <button className="st-btn big st-next-btn" onClick={goNext}>Next level →</button>}
                    <div className="st-actions-icons">
                      <button className="st-icon-btn" onClick={() => play(level)} title="Again" aria-label="Again"><SvgReplay /></button>
                      <button className="st-icon-btn" onClick={() => { setRun(null); setShowAll(false); setStage('menu') }} title="Back to cards" aria-label="Back to cards"><SvgCards /></button>
                    </div>
                  </div>
                )
              })()}
            </>}
          </div>
          {stage === 'result' && result && set.clinician && <Clinician result={result} level={level} recognition={recognition} onExport={exportJson} />}
        </main>
      )}
    </div>
  )
}
