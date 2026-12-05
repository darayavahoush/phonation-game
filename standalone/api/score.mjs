const REF_WORDS = {
  pa: 'pah', ba: 'bah', ma: 'mah', da: 'dah', ta: 'tah', ka: 'kah',
  na: 'nah', la: 'lah', wa: 'wah', ha: 'haa', ga: 'gah',
  bo: 'bow', bee: 'bee', moo: 'moo', mo: 'mow', ti: 'tea',
  a: 'ah', o: 'oh', e: 'eh', ee: 'ee', oo: 'oo', i: 'ee', u: 'oo',
  m: 'mm', mmm: 'mm', s: 'ss', sss: 'ss',
};

const DIGRAPHS = ['ch', 'sh', 'ng', 'ny', 'zh'];
function splitTarget(tg) {
  const s = (tg || '').trim().toLowerCase();
  if (!s) return ['p', 'a'];
  const c = DIGRAPHS.find((d) => s.startsWith(d)) || s[0];
  return [c, s.slice(c.length) || 'a'];
}

function normIpa(ph) {
  if (!ph) return '';
  if (ph === 'b' || ph === 'v') return 'b';
  if (ph === 'p') return 'p';
  if (ph === 'd' || ph === 'ð') return 'd';
  if (ph === 't' || ph === 'θ') return 't';
  if (ph === 'g') return 'g';
  if (ph === 'k') return 'k';
  if (ph === 'm') return 'm';
  if (ph === 'n') return 'n';
  if (ph === 'l') return 'l';
  return ph;
}

function parseMultipart(buf, contentType) {
  const m = /boundary=([^;\s]+)/i.exec(contentType || '');
  if (!m) return null;
  const boundary = Buffer.from(`--${m[1].replace(/^"|"$/g, '')}`);
  const out = {};
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const next = buf.indexOf(boundary, pos + boundary.length);
    if (next === -1) break;
    const part = buf.subarray(pos + boundary.length + 2, next - 2);
    const hdrEnd = part.indexOf('\r\n\r\n');
    if (hdrEnd !== -1) {
      const hdr = part.subarray(0, hdrEnd).toString('utf8');
      const body = part.subarray(hdrEnd + 4);
      const nm = /name="([^"]+)"/i.exec(hdr);
      if (nm) out[nm[1]] = /filename=/i.test(hdr) ? body : body.toString('utf8').trim();
    }
    pos = next;
  }
  return out;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, engine: 'azure-pronunciation-en-US' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ detail: 'Method not allowed' });
  }

  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION || 'centralindia';
  if (!key) {
    return res.status(500).json({ detail: 'AZURE_SPEECH_KEY missing' });
  }

  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);

  let wav = raw;
  let target = String(req.query?.target || 'pa');
  let reps = Number(req.query?.reps || 1);
  let consent = String(req.query?.consent || '');

  const ct = req.headers['content-type'] || '';
  if (ct.includes('multipart/form-data')) {
    const parts = parseMultipart(raw, ct);
    if (parts?.file) wav = parts.file;
    if (parts?.target) target = parts.target;
    if (parts?.reps) reps = Number(parts.reps) || 1;
    if (parts?.consent) consent = String(parts.consent);
  }

  if (!wav || wav.length < 44) {
    return res.status(400).json({ detail: 'recording too short' });
  }

  const tg = target.trim().toLowerCase();
  const [tc, tv] = splitTarget(tg);
  const refWord = REF_WORDS[tg] || `${tc}ah`;
  const nReps = Math.max(1, Math.min(8, Number.isFinite(reps) ? Math.round(reps) : 1));
  const referenceText = Array(nReps).fill(refWord).join(' ');

  const cfg = {
    ReferenceText: referenceText,
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: true,
    PhonemeAlphabet: 'IPA',
    NBestPhonemeCount: 5,
  };
  const paHdr = Buffer.from(JSON.stringify(cfg)).toString('base64');
  const url = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`;

  const t0 = Date.now();
  const azResp = await fetch(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
      Accept: 'application/json',
      'Pronunciation-Assessment': paHdr,
    },
    body: wav,
  });

  if (!azResp.ok) {
    const msg = await azResp.text();
    return res.status(502).json({ detail: `azure ${azResp.status}: ${msg.slice(0, 160)}` });
  }

  const data = await azResp.json();
  const nbest = data?.NBest?.[0];
  const words = (nbest?.Words || []).filter((w) => w.ErrorType !== 'Omission');
  if (!nbest || words.length === 0) {
    return res.status(422).json({ detail: 'no speech detected' });
  }

  const VOICED_COMP = { p: 'b', t: 'd', k: 'g' };
  const VOICELESS_COMP = { b: 'p', d: 't', g: 'k' };

  let worstAcc = 100;
  let badComp = null;
  let sumAcc = 0;

  for (const w of words) {
    const p0 = w.Phonemes?.[0];
    const acc = p0?.AccuracyScore ?? w.AccuracyScore ?? 0;
    const nb = p0?.NBestPhonemes || [];
    const nb0 = nb[0]?.Phoneme || '';
    const nbp0 = normIpa(nb0);
    sumAcc += acc;
    if (acc < worstAcc) worstAcc = acc;

    if (tc in VOICED_COMP) {
      const comp = VOICED_COMP[tc];
      // Indian-accent pa/ta/ka scores 30-88, whereas ba/da/ga scores 10-28 with nb0 === comp/m
      if (acc < 30 || (acc < 34 && nbp0 === comp)) {
        badComp = comp;
      }
    } else if (tc === 'm') {
      if (nbp0 === 'b') badComp = 'b';
    } else if (tc in VOICELESS_COMP) {
      const comp = VOICELESS_COMP[tc];
      // Unvoiced substitute (pa when expecting ba): nb0 is 'f'/'p'/'t'/'k' rather than voiced stop
      if (nb0 === 'f' || nbp0 === comp || acc < 35) {
        badComp = comp;
      }
    }
  }

  const meanAcc = sumAcc / words.length;
  let ranked;
  if (badComp) {
    const pTarget = Math.max(0.05, Math.min(0.35, worstAcc / 100));
    const pComp = +(1 - pTarget - 0.05).toFixed(4);
    ranked = [[badComp, pComp], [tc, +pTarget.toFixed(4)]];
  } else {
    const pTarget = +Math.max(0.72, Math.min(0.98, meanAcc / 100 + 0.35)).toFixed(4);
    const comp = VOICED_COMP[tc] || VOICELESS_COMP[tc] || 'b';
    ranked = [[tc, pTarget], [comp, +(1 - pTarget - 0.03).toFixed(4)]];
  }

  const consonantOk = !badComp;
  const topCons = ranked[0][0];
  const pCons = ranked[0][1];

  // Optional consented teacher-labeled sample storage for batch fine-tuning (no PII/user IDs)
  let savedForRetrain = false;
  const sasUrl = process.env.AZURE_RETRAIN_SAS_URL;
  const highConfidenceMatch = !badComp && meanAcc >= 45;
  const highConfidenceSub = !!badComp && worstAcc <= 26;
  if (consent === '1' && sasUrl && (highConfidenceMatch || highConfidenceSub)) {
    try {
      const [baseBlobUrl, sasToken] = sasUrl.split('?');
      const teacherConsonant = badComp || tc;
      const teacherLabel = `${teacherConsonant}${tv}`;
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const wavUrl = `${baseBlobUrl}/${teacherLabel}/${stamp}.wav?${sasToken}`;
      const metaUrl = `${baseBlobUrl}/${teacherLabel}/${stamp}.json?${sasToken}`;
      const meta = JSON.stringify({
        target: tg,
        teacherLabel,
        consonant: teacherConsonant,
        vowel: tv,
        confidence: highConfidenceMatch ? 'match' : 'substitution',
        azureMeanAcc: Math.round(meanAcc),
        azureWorstAcc: Math.round(worstAcc),
        wordsCount: words.length,
        ts: new Date().toISOString(),
      });
      const [wRes, mRes] = await Promise.all([
        fetch(wavUrl, { method: 'PUT', headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'audio/wav' }, body: wav }),
        fetch(metaUrl, { method: 'PUT', headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'application/json' }, body: meta }),
      ]);
      savedForRetrain = wRes.ok && mRes.ok;
    } catch {
      savedForRetrain = false;
    }
  }

  return res.status(200).json({
    consonant: { top: topCons, p: pCons, ranked },
    vowel: { top: tv, p: 0.9, ranked: [[tv, 0.9], ['a', 0.05]] },
    target: {
      consonant: tc,
      vowel: tv,
      p_consonant: +(ranked.find(([k]) => k === tc)?.[1] ?? 0).toFixed(4),
      p_vowel: 0.9,
      consonant_ok: consonantOk,
      vowel_ok: true,
      ok: consonantOk,
    },
    ms: Date.now() - t0,
    azure_mean_acc: Math.round(meanAcc),
    azure_worst_acc: Math.round(worstAcc),
    savedForRetrain,
  });
}
