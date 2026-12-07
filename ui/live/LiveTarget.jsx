// One entry point for every live (in-browser) level. Use it where you start a level whose
// engineFor(level) === 'live'.  <LiveTarget level={level} profileId={kid.id} onSuccess={...} />
import { useCallback, useState } from 'react';
import LiveTargetMeter from './LiveTargetMeter.jsx';
import PitchGlideMeter from './PitchGlideMeter.jsx';
import CalibrationFlow from './CalibrationFlow.jsx';
import { loadCalibration, saveCalibration, clearCalibration } from '../../recognition/calibrationStore.js';

export default function LiveTarget({ level, profileId = 'default', onSuccess, onStruggle, isClinician = false, voiceBase = '/audio/pg/' }) {
  const t = level.target;
  const [cal, setCal] = useState(() => loadCalibration(profileId));
  const [skipped, setSkipped] = useState(false);

  const finishCal = useCallback((c) => {
    if (c) { saveCalibration(profileId, c); setCal(c); } else setSkipped(true);
  }, [profileId]);

  if (t.type !== 'pitch') {
    return <LiveTargetMeter key={level.id} target={t} onSuccess={() => onSuccess?.(level)} showControls={isClinician} />;
  }
  if (!cal && !skipped && t.direction !== 'steady') {
    return <CalibrationFlow onDone={finishCal} voiceBase={voiceBase} />;
  }
  return (
    <div>
      <PitchGlideMeter key={level.id} level={level} calibration={cal} onSuccess={onSuccess} onStruggle={onStruggle} voiceBase={voiceBase} />
      {cal && (
        <p style={{ textAlign: 'center', marginTop: 8 }}>
          <button type="button" onClick={() => { clearCalibration(profileId); setCal(null); setSkipped(false); }}
            style={{ background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}>
            Find my voice again
          </button>
        </p>
      )}
    </div>
  );
}
