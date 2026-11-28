import React, { useState, useEffect } from 'react';

const API_BASE_URL = 'http://localhost:3000/api';

const AI_MODES = [
  {
    id: 'simplify',
    label: 'Simplify (Plain Language)',
    hint: 'Rewrites dense academic text into clearer, dyslexia-friendly sentences.'
  },
  {
    id: 'summarize',
    label: 'Summarize (Short Takeaway)',
    hint: 'Condenses a study passage into 2 concise, easy-to-scan sentences.'
  },
  {
    id: 'explain',
    label: 'Explain Core Concept',
    hint: 'Explains the main idea of the study passage in everyday language.'
  }
];

const SIMPLIFICATION_TIERS = {
  original: {
    label: 'Original Academic Text (High Lexical Density)',
    readingEase: 'Flesch-Kincaid Grade 16 (Graduate)',
    text: 'Phonological processing deficits in neurodivergent populations frequently manifest as attenuated orthographic-to-phonological mapping efficiency, thereby escalating extraneous working memory taxation during timed comprehension assessments.',
    takeaways: [
      'Uses complex multi-syllabic clinical terminology.',
      'Long subordinate clauses increase eye-tracking regressions.',
      'High cognitive load leaves less working memory for core concepts.'
    ]
  },
  intermediate: {
    label: 'Tier 2: Guided University Summary (Balanced)',
    readingEase: 'Flesch-Kincaid Grade 10 (Standard Undergrad)',
    text: 'Students with dyslexia often spend extra mental energy connecting written letters to speech sounds. During timed exams, this extra decoding effort can overload working memory and slow down reading comprehension.',
    takeaways: [
      'Preserves academic accuracy while splitting dense clauses.',
      'Highlights the cause-and-effect link between decoding and working memory.',
      'Ideal for lecture preparation and seminar discussion.'
    ]
  },
  essential: {
    label: 'Tier 1: Plain-Language Core Concept (Fast Scan)',
    readingEase: 'Flesch-Kincaid Grade 7 (Quick Overview)',
    text: 'Matching letters to sounds takes extra brainpower for readers with dyslexia. When text is clearer and shorter, students can focus on understanding the big ideas instead of getting stuck on long words.',
    takeaways: [
      'Short, direct sentences with familiar everyday vocabulary.',
      'Eliminates passive voice and nested clauses.',
      'Best for quick pre-reading before diving into technical chapters.'
    ]
  }
};

function getMaterialPassage(material) {
  if (!material) return '';
  if (material.excerpt) return material.excerpt;
  return `${material.title} is a ${material.readingLevel.toLowerCase()} level university study module in ${material.subject} taking approximately ${material.estimatedMinutes} minutes to complete.`;
}

export default function AiSimplifier({ initialMaterial, onLookupWord }) {
  const [materials, setMaterials] = useState([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  const [text, setText] = useState(
    'Mitochondria act as the power stations of eukaryotic cells. By breaking down glucose molecules through glycolysis, the citric acid cycle, and oxidative phosphorylation, they synthesize adenosine triphosphate (ATP), the chemical energy currency that fuels muscle contraction, active transport, and neural signaling.'
  );
  const [mode, setMode] = useState('simplify');
  const [aiInfo, setAiInfo] = useState(null);

  const [status, setStatus] = useState('idle'); // idle | loading | success | error
  const [result, setResult] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [inputError, setInputError] = useState('');

  // Reference tier preview state (preserved from Lab 4)
  const [selectedTier, setSelectedTier] = useState('intermediate');

  useEffect(() => {
    let isMounted = true;

    fetch(`${API_BASE_URL}/materials`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!isMounted || !Array.isArray(data)) return;
        setMaterials(data);
        if (!initialMaterial && data.length > 0) {
          setSelectedMaterialId(String(data[0].id));
          setText(getMaterialPassage(data[0]));
        }
      })
      .catch(() => {
        if (isMounted) setMaterials([]);
      });

    fetch(`${API_BASE_URL}/ai/info`)
      .then((res) => (res.ok ? res.json() : null))
      .then((info) => {
        if (isMounted && info) setAiInfo(info);
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [initialMaterial]);

  useEffect(() => {
    if (initialMaterial) {
      setSelectedMaterialId(String(initialMaterial.id));
      setText(getMaterialPassage(initialMaterial));
      setResult(null);
      setStatus('idle');
      setErrorMessage('');
      setInputError('');
    }
  }, [initialMaterial]);

  const handleMaterialSelect = (e) => {
    const id = e.target.value;
    setSelectedMaterialId(id);
    setInputError('');
    if (!id) return;
    const chosen = materials.find((m) => String(m.id) === String(id));
    if (chosen) {
      setText(getMaterialPassage(chosen));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();

    if (trimmed.length < 20) {
      setInputError('Please enter at least 20 characters of study text (or pick a study material).');
      return;
    }
    if (trimmed.length > 2000) {
      setInputError('Study text must be 2000 characters or fewer.');
      return;
    }

    setInputError('');
    setStatus('loading');
    setResult(null);
    setErrorMessage('');

    try {
      const response = await fetch(`${API_BASE_URL}/ai/simplify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          mode,
          materialId: selectedMaterialId || null
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `AI request failed with status ${response.status}.`);
      }

      setResult(data);
      setStatus('success');
    } catch (err) {
      const isNetwork = err instanceof TypeError;
      setErrorMessage(
        isNetwork
          ? 'Could not connect to the Express backend. Start it with "cd server && npm start".'
          : err.message
      );
      setStatus('error');
    }
  };

  const activeModeMeta = AI_MODES.find((m) => m.id === mode) || AI_MODES[0];

  return (
    <div>
      <section className="hero-section">
        <div className="hero-grid">
          <div className="hero-content">
            <span className="hero-badge">
              Lead Author: Usser Aidana &bull; Backend AI ({aiInfo ? aiInfo.model : 'Transformers.js'})
            </span>
            <h1>AI Study Text Simplifier</h1>
            <p className="hero-lead">
              Select a study module from your LexiLearn library or paste a dense academic paragraph.
              Our Express backend (<code>POST /api/ai/simplify</code>) runs an AI language model to
              simplify, summarize, or explain the text for dyslexia-friendly reading.
            </p>
          </div>
          <div className="hero-visual">
            <img
              src="/images/text-simplification-diagram.svg"
              alt="Diagram showing dense academic text converted into structured simplified tiers"
              width="480"
              height="340"
            />
          </div>
        </div>
      </section>

      {/* Live Backend AI Feature (Part 3) */}
      <section className="section-block">
        <div className="form-card">
          <div className="badge-row">
            <span className="badge">Live Backend AI &bull; POST /api/ai/simplify</span>
            {aiInfo && (
              <span className="badge badge-neutral">
                Provider: {aiInfo.provider} &bull; Model: {aiInfo.model}
              </span>
            )}
          </div>

          <h2>Simplify or Summarize Study Material</h2>
          <p className="text-muted">
            Connected directly to your Study Library data. Pick a course module or paste any
            difficult academic passage below.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="ai-material-select">Load from Study Library</label>
                <select
                  id="ai-material-select"
                  value={selectedMaterialId}
                  onChange={handleMaterialSelect}
                >
                  <option value="">Custom passage (paste your own text)</option>
                  {materials.map((item) => (
                    <option key={item.id} value={String(item.id)}>
                      {item.title} ({item.subject} &bull; {item.readingLevel})
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  Selecting a module loads its study passage from <code>GET /api/materials</code>.
                </span>
              </div>

              <div className="form-group">
                <label htmlFor="ai-mode-select">AI Support Mode</label>
                <select
                  id="ai-mode-select"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  {AI_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <span className="field-hint">{activeModeMeta.hint}</span>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="ai-input-text">Academic Study Passage *</label>
              <textarea
                id="ai-input-text"
                rows="4"
                className={inputError ? 'input-error' : ''}
                placeholder="Paste a dense university paragraph (at least 20 characters)..."
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (inputError) setInputError('');
                }}
              />
              <span className="field-hint">{text.trim().length} / 2000 characters</span>
              {inputError && <span className="field-error">{inputError}</span>}
            </div>

            <div className="cta-group" style={{ marginTop: '0.75rem' }}>
              <button type="submit" className="btn btn-primary" disabled={status === 'loading'}>
                {status === 'loading' ? 'Processing with AI...' : 'Run AI Adaptation'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={status === 'loading'}
                onClick={() => {
                  setSelectedMaterialId('');
                  setText('');
                  setResult(null);
                  setStatus('idle');
                  setErrorMessage('');
                  setInputError('');
                }}
              >
                Clear Text
              </button>
            </div>
          </form>
        </div>

        {/* Loading, Error, and Success States */}
        <div style={{ marginTop: '1.5rem' }} aria-live="polite">
          {status === 'loading' && (
            <div className="status-banner info" role="status">
              Running AI model on the Express backend... (The very first request may take a few
              seconds while the model loads into memory.)
            </div>
          )}

          {status === 'error' && (
            <div className="status-banner error" role="alert">
              {errorMessage}
            </div>
          )}

          {status === 'success' && result && (
            <article className="card pane-simplified">
              <div>
                <div className="badge-row">
                  <span className="badge badge-success">AI Result Ready</span>
                  <span className="badge">Mode: {result.mode}</span>
                  <span className="badge badge-neutral">Model: {result.model}</span>
                  {result.readability && (
                    <span className="badge badge-neutral">
                      {result.readability.originalWords} words &rarr; {result.readability.resultWords} words
                    </span>
                  )}
                  {result.cached && <span className="badge badge-neutral">Cached</span>}
                </div>

                {result.material && (
                  <p className="text-muted">
                    <strong>Linked Study Module:</strong> {result.material.title} ({result.material.subject})
                  </p>
                )}

                <h3>Dyslexia-Friendly Output</h3>
                <blockquote
                  style={{
                    fontSize: '1.16rem',
                    lineHeight: '1.9',
                    padding: '1.25rem',
                    background: 'var(--bg-card)',
                    borderLeft: '5px solid var(--brand-primary)',
                    borderRadius: 'var(--radius-sm)',
                    margin: '0.85rem 0 1.25rem'
                  }}
                >
                  {result.result}
                </blockquote>

                {Array.isArray(result.sentences) && result.sentences.length > 1 && (
                  <div style={{ marginBottom: '1rem' }}>
                    <h3>Step-by-Step Sentence Breakdown</h3>
                    <ul>
                      {result.sentences.map((sentence, idx) => (
                        <li key={idx}>{sentence}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {Array.isArray(result.hardWords) && result.hardWords.length > 0 && (
                  <div style={{ marginTop: '1rem' }}>
                    <p className="text-muted" style={{ marginBottom: '0.5rem' }}>
                      <strong>Hard words found in original text</strong> (click any word to look it
                      up in Word Helper):
                    </p>
                    <div className="badge-row">
                      {result.hardWords.map((word) => (
                        <button
                          key={word}
                          type="button"
                          className="icon-btn"
                          onClick={() => onLookupWord && onLookupWord(word)}
                        >
                          {word}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </article>
          )}
        </div>
      </section>

      {/* Reference Comparison Tiers (preserved from earlier lab) */}
      <section className="section-block">
        <div className="workspace-box">
          <div className="workspace-toolbar">
            <div>
              <h2>Reference: Compare Reading Complexity Tiers</h2>
              <p className="text-muted" style={{ marginBottom: 0 }}>
                Example showing how academic prose maps to Tier 2 and Tier 1 dyslexia-friendly
                reading levels.
              </p>
            </div>
            <div className="a11y-controls">
              <button
                type="button"
                className={`icon-btn ${selectedTier === 'original' ? 'icon-btn-active' : ''}`}
                onClick={() => setSelectedTier('original')}
              >
                Original Academic
              </button>
              <button
                type="button"
                className={`icon-btn ${selectedTier === 'intermediate' ? 'icon-btn-active' : ''}`}
                onClick={() => setSelectedTier('intermediate')}
              >
                Tier 2: Guided Summary
              </button>
              <button
                type="button"
                className={`icon-btn ${selectedTier === 'essential' ? 'icon-btn-active' : ''}`}
                onClick={() => setSelectedTier('essential')}
              >
                Tier 1: Plain Language
              </button>
            </div>
          </div>

          <div className="pane">
            <div className="badge-row">
              <span className="badge">{SIMPLIFICATION_TIERS[selectedTier].label}</span>
              <span className="badge badge-neutral">
                {SIMPLIFICATION_TIERS[selectedTier].readingEase}
              </span>
            </div>
            <blockquote
              style={{
                fontSize: '1.15rem',
                lineHeight: '1.85',
                padding: '1.15rem',
                background: 'var(--bg-primary)',
                borderLeft: '5px solid var(--brand-primary)',
                borderRadius: 'var(--radius-sm)',
                margin: '0.85rem 0 1.15rem'
              }}
            >
              {SIMPLIFICATION_TIERS[selectedTier].text}
            </blockquote>

            <h3>Why This Tier Works</h3>
            <ul>
              {SIMPLIFICATION_TIERS[selectedTier].takeaways.map((point, idx) => (
                <li key={idx}>{point}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
