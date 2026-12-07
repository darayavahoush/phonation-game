import { useEffect, useState } from 'react'

// Illustrated animated story beat with voice narration and zero emoji clutter
export default function Scene({ lines, cast, world, worldImg, avatarImg, avatarName, onDone, onSpeak }) {
  const [i, setI] = useState(0)
  const L = lines[i]
  const w = cast[L.who] || cast.narr
  const last = i === lines.length - 1

  useEffect(() => {
    onSpeak?.(L.text)
  }, [i]) // eslint-disable-line react-hooks/exhaustive-deps

  const next = () => (last ? onDone() : setI(i + 1))

  return (
    <main className="st-scene" onClick={next}>
      {worldImg && <div className="st-scene-backdrop" style={{ backgroundImage: `url(${worldImg})` }} aria-hidden="true" />}
      <div className="st-scene-hero" key={i}>
        <div className="st-scene-ring" />
        <img className="st-scene-avatar" src={avatarImg || '/companions/lumi.jpg'} alt={avatarName || 'Companion'} />
      </div>
      <div className="st-scene-card" role="status" aria-live="polite" onClick={(e) => e.stopPropagation()}>
        <span className="st-scene-who">{L.tag === 'twist' ? 'Plot Twist' : w.name} · {world?.name}</span>
        <p className="st-scene-line">{L.text}</p>
        <div className="st-scene-bar">
          <span className="st-scene-step">{i + 1} / {lines.length}</span>
          <button className="st-btn ghost" onClick={() => onSpeak?.(L.text)}>Hear it</button>
          <button className="st-btn big st-scene-go" onClick={next}>{last ? 'Let’s go! →' : 'Next →'}</button>
        </div>
      </div>
    </main>
  )
}
