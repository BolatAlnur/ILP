import React, { useState, useEffect, useCallback } from 'react';

const API_BASE_URL = 'http://localhost:3000/api';

// Word Helper: looks up a hard word via OUR backend (GET /api/words/:word),
// which calls the external Free Dictionary API and returns only useful fields.
export default function WordHelper({ initialWord = '' }) {
  const [query, setQuery] = useState(initialWord);
  const [suggestions, setSuggestions] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | loading | success | error
  const [result, setResult] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [inputError, setInputError] = useState('');

  // Own endpoint #2 used by the frontend: suggestions built from study material titles
  useEffect(() => {
    let isMounted = true;
    fetch(`${API_BASE_URL}/words/suggestions`)
      .then((res) => (res.ok ? res.json() : { words: [] }))
      .then((data) => {
        if (isMounted) setSuggestions(Array.isArray(data.words) ? data.words : []);
      })
      .catch(() => {
        if (isMounted) setSuggestions([]);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const lookup = useCallback(async (rawWord) => {
    const word = rawWord.trim();
    if (!/^[A-Za-z]+(?:[-'][A-Za-z]+)*$/.test(word) || word.length < 2) {
      setInputError('Enter one English word (letters, hyphen or apostrophe only).');
      return;
    }
    setInputError('');
    setStatus('loading');
    setResult(null);
    setErrorMessage('');

    try {
      const res = await fetch(`${API_BASE_URL}/words/${encodeURIComponent(word)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed with status ${res.status}.`);
      }
      setResult(data);
      setStatus('success');
    } catch (err) {
      const isNetwork = err instanceof TypeError;
      setErrorMessage(
        isNetwork
          ? 'Could not connect to the backend server. Start it with "cd server && npm start".'
          : err.message
      );
      setStatus('error');
    }
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    lookup(query);
  };

  const handleSuggestion = (word) => {
    setQuery(word);
    lookup(word);
  };

  useEffect(() => {
    if (initialWord) {
      setQuery(initialWord);
      lookup(initialWord);
    }
  }, [initialWord, lookup]);

  return (
    <div>
      <section className="hero-section">
        <div className="hero-content">
          <span className="hero-badge">External Public API &bull; Free Dictionary API</span>
          <h1>Word Helper</h1>
          <p className="hero-lead">
            Stuck on a long word? Look it up to see how it is pronounced, listen to it, and read a
            short plain definition. Requests go through our Express backend{' '}
            <code>GET /api/words/:word</code>, which calls the dictionary API and sends back only
            the fields we need.
          </p>
        </div>
      </section>

      <section className="section-block">
        <div className="form-panel">
          <span className="section-tag">Look up a word</span>
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label htmlFor="word-input">Word *</label>
              <input
                id="word-input"
                type="text"
                className={`form-control ${inputError ? 'input-error' : ''}`}
                placeholder="e.g., respiration"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
              />
              {inputError && <span className="field-error">{inputError}</span>}
            </div>
            <div className="cta-group">
              <button type="submit" className="btn btn-primary" disabled={status === 'loading'}>
                {status === 'loading' ? 'Searching...' : 'Look Up Word'}
              </button>
            </div>
          </form>

          {suggestions.length > 0 && (
            <div style={{ marginTop: '1.25rem' }}>
              <p className="text-muted">Hard words from your study materials:</p>
              <div className="badge-row">
                {suggestions.map((word) => (
                  <button
                    key={word}
                    type="button"
                    className="icon-btn"
                    onClick={() => handleSuggestion(word)}
                  >
                    {word}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ marginTop: '1.5rem' }} aria-live="polite">
          {status === 'loading' && (
            <div className="status-banner info" role="status">
              Loading definition...
            </div>
          )}

          {status === 'error' && (
            <div className="status-banner error" role="alert">
              {errorMessage}
            </div>
          )}

          {status === 'success' && result && (
            <article className="card">
              <div className="badge-row">
                <span className="badge badge-success">Loaded successfully</span>
                {result.cached && <span className="badge badge-neutral">From cache</span>}
              </div>
              <h2>{result.word}</h2>
              {result.phonetic && <p className="text-muted">Pronunciation: {result.phonetic}</p>}
              {result.audio && (
                <audio controls src={result.audio} aria-label={`Pronunciation of ${result.word}`}>
                  Your browser does not support audio playback.
                </audio>
              )}

              {result.meanings.map((meaning, i) => (
                <div key={`${meaning.partOfSpeech}-${i}`} style={{ marginTop: '1rem' }}>
                  <h3>{meaning.partOfSpeech}</h3>
                  <ul>
                    {meaning.definitions.map((def, j) => (
                      <li key={j}>
                        {def.definition}
                        {def.example && (
                          <em>
                            {' '}
                            &mdash; e.g. &ldquo;{def.example}&rdquo;
                          </em>
                        )}
                      </li>
                    ))}
                  </ul>
                  {meaning.synonyms.length > 0 && (
                    <p className="text-muted">Similar words: {meaning.synonyms.join(', ')}</p>
                  )}
                </div>
              ))}

              {result.sourceUrl && (
                <p className="text-muted" style={{ marginTop: '1rem' }}>
                  Source:{' '}
                  <a href={result.sourceUrl} target="_blank" rel="noreferrer">
                    Wiktionary
                  </a>
                </p>
              )}
            </article>
          )}
        </div>
      </section>
    </div>
  );
}
