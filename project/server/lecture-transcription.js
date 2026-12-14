const endpoint = 'https://api.elevenlabs.io/v1/speech-to-text';
const timeout = 120_000;

function transcriptSegments(result, duration) {
  const words = Array.isArray(result?.words) ? result.words.filter(item => item?.type === 'word') : [];
  const lastWordEnd = words.at(-1)?.end;
  if (!Number.isFinite(lastWordEnd) || lastWordEnd <= 0) throw new Error('invalid_transcript');

  const reportedDuration = result.audio_duration_secs;
  // Without a reported duration, don't turn a potentially truncated result into a complete one.
  const coverage = reportedDuration ?? lastWordEnd;
  if (!Number.isFinite(coverage) || coverage <= 0 ||
      (duration && Math.abs(coverage - duration) > Math.min(35, Math.max(3, duration * 0.02)))) {
    throw new Error('invalid_audio_coverage');
  }

  const end = Math.ceil(Math.max(coverage, lastWordEnd));
  if (end >= 36000) throw new Error('invalid_audio_duration');

  const segmentLength = Math.max(20, Math.ceil(end / 720));
  const segments = Array.from({ length: Math.ceil(end / segmentLength) }, (_, index) => ({
    start: index * segmentLength,
    end: Math.min(end, (index + 1) * segmentLength),
    words: [],
  }));
  let lastStart = 0;
  for (const word of words) {
    if (!Number.isFinite(word.start) || !Number.isFinite(word.end) || word.start < lastStart ||
        word.start >= end || word.end < word.start || word.end > end || typeof word.text !== 'string' || !word.text.trim()) {
      throw new Error('invalid_word_timing');
    }
    segments[Math.floor(word.start / segmentLength)].words.push(word.text);
    lastStart = word.start;
  }
  return { segments: segments.map(({ start, end, words }) => ({ start, end, text: words.join(' ') })) };
}

export async function transcribeWithElevenLabs(audio, mimeType, apiKey, duration) {
  const form = new FormData();
  form.set('model_id', 'scribe_v3');
  form.set('language_code', 'ara');
  form.set('timestamps_granularity', 'word');
  form.set('tag_audio_events', 'false');
  const extension = ({ 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav' })[mimeType]
    ?? (/^[a-z0-9]+$/.test(mimeType.split('/')[1]) ? mimeType.split('/')[1] : 'bin');
  form.set('file', new Blob([audio], { type: mimeType }), `lecture.${extension}`);
  const headers = { 'xi-api-key': apiKey };
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: form,
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const result = await response.json();
  try {
    return transcriptSegments(result, duration);
  } finally {
    if (typeof result?.transcription_id === 'string' && /^[a-zA-Z0-9_-]+$/.test(result.transcription_id)) {
      try {
        const deleted = await fetch(`${endpoint}/transcripts/${result.transcription_id}`, {
          method: 'DELETE', headers, redirect: 'error', signal: AbortSignal.timeout(5000),
        });
        if (!deleted.ok && deleted.status !== 404) console.warn(`ElevenLabs transcript cleanup HTTP ${deleted.status}`);
      } catch {
        console.warn('ElevenLabs transcript cleanup failed');
      }
    }
  }
}
