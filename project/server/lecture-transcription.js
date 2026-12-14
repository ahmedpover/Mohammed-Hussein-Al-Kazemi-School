const endpoint = 'https://api.deepgram.com/v1/listen?model=nova-3&language=ar&punctuate=true&mip_opt_out=true';
const timeout = 60_000;

export async function transcribeWithDeepgram(audio, mimeType, apiKey, duration) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': mimeType },
    body: audio,
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const result = await response.json();
  const reportedDuration = result.metadata?.duration;
  const end = Math.ceil(reportedDuration);
  const words = result.results?.channels?.[0]?.alternatives?.[0]?.words;
  if (!Number.isFinite(reportedDuration) || end < 1 || end >= 36000 || !Array.isArray(words) || !words.length ||
      (duration && Math.abs(reportedDuration - duration) > Math.min(35, Math.max(3, duration * 0.02)))) {
    throw new Error('invalid_transcript');
  }

  const segmentLength = Math.max(20, Math.ceil(end / 720));
  const segments = Array.from({ length: Math.ceil(end / segmentLength) }, (_, index) => ({
    start: index * segmentLength,
    end: Math.min(end, (index + 1) * segmentLength),
    words: [],
  }));
  let lastStart = 0;
  for (const word of words) {
    const text = word?.punctuated_word || word?.word;
    if (!Number.isFinite(word?.start) || !Number.isFinite(word.end) || word.start < lastStart ||
        word.start >= end || word.end < word.start || word.end > end || typeof text !== 'string' || !text.trim()) {
      throw new Error('invalid_word_timing');
    }
    segments[Math.floor(word.start / segmentLength)].words.push(text);
    lastStart = word.start;
  }
  return { segments: segments.map(({ start, end, words }) => ({ start, end, text: words.join(' ') })) };
}
