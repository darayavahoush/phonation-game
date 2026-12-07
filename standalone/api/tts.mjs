function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default async function handler(req, res) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION || 'centralindia';
  if (!key) {
    return res.status(500).json({ detail: 'AZURE_SPEECH_KEY missing' });
  }

  let text = String(req.query?.text || '');
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (body?.text) text = String(body.text);
    } catch {}
  }

  // Strip *stage directions* like *snore* so TTS never reads them aloud literally
  const clean = text.replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!clean) {
    return res.status(400).json({ detail: 'text required' });
  }

  const ssml = `<speak version='1.0' xml:lang='en-IN'><voice xml:lang='en-IN' name='en-IN-NeerjaNeural'><prosody rate='-6%' pitch='+2Hz'>${escapeXml(clean)}</prosody></voice></speak>`;
  const azResp = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-16khz-32kbitrate-mono-mp3',
      'User-Agent': 'SoundSprout',
    },
    body: ssml,
  });

  if (!azResp.ok) {
    return res.status(502).json({ detail: `azure tts ${azResp.status}` });
  }

  const audioBuf = Buffer.from(await azResp.arrayBuffer());
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.status(200).send(audioBuf);
}
