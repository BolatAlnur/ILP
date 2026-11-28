// Service module for the external public API: Free Dictionary API (https://dictionaryapi.dev)
// No API key is required. The backend calls it, trims the response and returns only useful fields.

const DICTIONARY_API_URL =
  process.env.DICTIONARY_API_URL || 'https://api.dictionaryapi.dev/api/v2/entries/en';
const TIMEOUT_MS = Number(process.env.EXTERNAL_API_TIMEOUT_MS) || 6000;
const CACHE_TTL_MS = 10 * 60 * 1000;

const cache = new Map(); // word -> { data, expiresAt }

class ExternalApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ExternalApiError';
    this.status = status;
  }
}

// Keeps only the fields the React UI needs (word, phonetic, audio, short meanings).
function simplifyEntries(entries) {
  const first = entries[0];

  let phonetic = '';
  let audio = '';
  for (const entry of entries) {
    if (!phonetic) {
      phonetic =
        entry.phonetic ||
        (entry.phonetics || []).map((p) => p.text).find(Boolean) ||
        '';
    }
    if (!audio) {
      audio = (entry.phonetics || []).map((p) => p.audio).find(Boolean) || '';
    }
  }

  const meanings = [];
  for (const entry of entries) {
    for (const meaning of entry.meanings || []) {
      if (meanings.length >= 3) break;
      const definitions = (meaning.definitions || []).slice(0, 2).map((d) => ({
        definition: d.definition,
        example: d.example || null
      }));
      if (definitions.length === 0) continue;
      meanings.push({
        partOfSpeech: meaning.partOfSpeech || 'unknown',
        definitions,
        synonyms: (meaning.synonyms || []).slice(0, 5)
      });
    }
  }

  return {
    word: first.word,
    phonetic,
    audio,
    meanings,
    sourceUrl: (first.sourceUrls && first.sourceUrls[0]) || null
  };
}

async function lookupWord(word, fetchImpl = fetch) {
  const key = word.toLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, cached: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetchImpl(`${DICTIONARY_API_URL}/${encodeURIComponent(key)}`, {
      signal: controller.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ExternalApiError('The dictionary service took too long to respond.', 504);
    }
    throw new ExternalApiError('Could not reach the dictionary service.', 502);
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 404) {
    throw new ExternalApiError(`No definition found for "${word}".`, 404);
  }
  if (!response.ok) {
    throw new ExternalApiError(`Dictionary service returned status ${response.status}.`, 502);
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new ExternalApiError('Dictionary service returned invalid data.', 502);
  }
  if (!Array.isArray(body) || body.length === 0) {
    throw new ExternalApiError(`No definition found for "${word}".`, 404);
  }

  const data = simplifyEntries(body);
  cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
  return { ...data, cached: false };
}

module.exports = { lookupWord, simplifyEntries, ExternalApiError };
