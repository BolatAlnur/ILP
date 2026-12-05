// Native English Text-to-Speech (TTS) audio service for LexiLearn
// Streams clean, accent-free American (en-US) or British (en-GB) English MP3 audio
// through the Express backend so audio quality does not depend on local OS voices.

const ALLOWED_ACCENTS = ['en-US', 'en-GB', 'en-AU'];
const TIMEOUT_MS = Number(process.env.TTS_TIMEOUT_MS) || 8000;
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CHUNK_CHARS = 180;
const MAX_TOTAL_CHARS = 1000;

const cache = new Map(); // key -> { buffer, expiresAt }

class TtsServiceError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'TtsServiceError';
    this.status = status;
  }
}

function splitIntoChunks(text, maxLen = MAX_CHUNK_CHARS) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const words = cleaned.split(' ');
  const chunks = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxLen);
    } else if (current.length + 1 + word.length <= maxLen) {
      current += ` ${word}`;
    } else {
      chunks.push(current);
      current = word.slice(0, maxLen);
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function fetchMp3Chunk(chunkText, accent, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(
    accent
  )}&client=tw-ob&q=${encodeURIComponent(chunkText)}`;

  let response;
  try {
    response = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'audio/mpeg,*/*'
      }
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new TtsServiceError('TTS audio service timed out.', 504);
    }
    throw new TtsServiceError('Could not reach TTS audio service.', 502);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new TtsServiceError(`TTS audio service returned status ${response.status}.`, 502);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length === 0) {
    throw new TtsServiceError('TTS audio service returned empty audio.', 502);
  }
  return buffer;
}

async function synthesizeEnglishSpeech({ text, accent = 'en-US' }, fetchImpl = fetch) {
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleanText) {
    throw new TtsServiceError('Query parameter "text" is required.', 400);
  }
  if (cleanText.length > MAX_TOTAL_CHARS) {
    throw new TtsServiceError(`Text must be ${MAX_TOTAL_CHARS} characters or fewer.`, 400);
  }

  const safeAccent = ALLOWED_ACCENTS.includes(accent) ? accent : 'en-US';
  const cacheKey = `${safeAccent}|${cleanText.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.buffer;
  }

  const chunks = splitIntoChunks(cleanText, MAX_CHUNK_CHARS);
  const buffers = [];
  for (const chunk of chunks) {
    const mp3 = await fetchMp3Chunk(chunk, safeAccent, fetchImpl);
    buffers.push(mp3);
  }

  const finalBuffer = Buffer.concat(buffers);
  cache.set(cacheKey, { buffer: finalBuffer, expiresAt: Date.now() + CACHE_TTL_MS });
  return finalBuffer;
}

module.exports = {
  synthesizeEnglishSpeech,
  TtsServiceError,
  ALLOWED_ACCENTS
};
