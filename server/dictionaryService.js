// Service module for the external public API: Free Dictionary API (https://dictionaryapi.dev)
// with automatic fallback to the public Datamuse API (https://api.datamuse.com) when cloud IPs
// receive HTTP 403 from Cloudflare. No API key is required.

const DICTIONARY_API_URL =
  process.env.DICTIONARY_API_URL || 'https://api.dictionaryapi.dev/api/v2/entries/en';
const DATAMUSE_API_URL =
  process.env.DATAMUSE_API_URL || 'https://api.datamuse.com/words';
const TIMEOUT_MS = Number(process.env.EXTERNAL_API_TIMEOUT_MS) || 6000;
const CACHE_TTL_MS = 10 * 60 * 1000;

const cache = new Map(); // word -> { data, expiresAt }

const POS_LABELS = {
  n: 'noun',
  v: 'verb',
  adj: 'adjective',
  adv: 'adverb',
  u: 'other'
};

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

async function lookupViaDatamuse(word, key, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetchImpl(
      `${DATAMUSE_API_URL}?sp=${encodeURIComponent(key)}&md=d&max=1`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      }
    );
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ExternalApiError('The dictionary service took too long to respond.', 504);
    }
    throw new ExternalApiError('Could not reach the dictionary service.', 502);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new ExternalApiError(`Dictionary service returned status ${response.status}.`, 502);
  }

  const body = await response.json().catch(() => null);
  const match =
    Array.isArray(body) &&
    body.find((item) => item && String(item.word || '').toLowerCase() === key && Array.isArray(item.defs) && item.defs.length > 0);

  if (!match) {
    throw new ExternalApiError(`No definition found for "${word}".`, 404);
  }

  const grouped = new Map();
  for (const rawDef of match.defs) {
    const [posCode, ...rest] = String(rawDef).split('\t');
    const defText = rest.join('\t').trim();
    if (!defText) continue;
    const partOfSpeech = POS_LABELS[posCode] || posCode || 'other';
    if (!grouped.has(partOfSpeech)) grouped.set(partOfSpeech, []);
    const list = grouped.get(partOfSpeech);
    if (list.length < 2) {
      list.push({ definition: defText, example: null });
    }
  }

  const meanings = Array.from(grouped.entries())
    .slice(0, 3)
    .map(([partOfSpeech, definitions]) => ({
      partOfSpeech,
      definitions,
      synonyms: []
    }));

  if (meanings.length === 0) {
    throw new ExternalApiError(`No definition found for "${word}".`, 404);
  }

  return {
    word: match.word,
    phonetic: '',
    audio: '',
    meanings,
    sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(key)}`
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
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LexiLearn/1.0 (+https://lexilearn-web.onrender.com)'
      }
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ExternalApiError('The dictionary service took too long to respond.', 504);
    }
    throw new ExternalApiError('Could not reach the dictionary service.', 502);
  } finally {
    clearTimeout(timer);
  }

  // Some cloud datacenter IPs receive HTTP 403 from dictionaryapi.dev; fall back to Datamuse public API.
  if (response.status === 403) {
    const data = await lookupViaDatamuse(word, key, fetchImpl);
    cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return { ...data, cached: false };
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
