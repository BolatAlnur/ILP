import React, { useState, useEffect, useRef, useMemo } from 'react';
import { API_BASE_URL } from '../api';

const DEFAULT_PASSAGE =
  'Cellular respiration converts glucose into usable ATP energy inside the mitochondria. Listening while following highlighted text helps readers with dyslexia stay focused and absorb academic concepts.';

function getMaterialPassage(material) {
  if (!material) return DEFAULT_PASSAGE;
  if (material.excerpt) return material.excerpt;
  return `${material.title} is a ${material.readingLevel.toLowerCase()} level university study module in ${material.subject} taking approximately ${material.estimatedMinutes} minutes to complete.`;
}

function tokenizeWordsWithOffsets(text) {
  const result = [];
  const regex = /\S+/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    result.push({
      word: match[0],
      start: match.index,
      end: match.index + match[0].length
    });
  }
  return result;
}

export default function AudioSupport({ initialMaterial = null }) {
  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  const [materials, setMaterials] = useState([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState(
    initialMaterial ? String(initialMaterial.id) : ''
  );
  const [passageText, setPassageText] = useState(
    initialMaterial ? getMaterialPassage(initialMaterial) : DEFAULT_PASSAGE
  );
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [voices, setVoices] = useState([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');

  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activeHighlightIndex, setActiveHighlightIndex] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');

  const fallbackTimerRef = useRef(null);
  const boundarySeenRef = useRef(false);

  const wordTokens = useMemo(() => tokenizeWordsWithOffsets(passageText), [passageText]);

  const clearFallbackTimer = () => {
    if (fallbackTimerRef.current) {
      clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  };

  const stopSpeech = () => {
    clearFallbackTimer();
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setIsPaused(false);
  };

  // Load study materials from backend SQL database
  useEffect(() => {
    let isMounted = true;
    fetch(`${API_BASE_URL}/materials`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!isMounted || !Array.isArray(data)) return;
        setMaterials(data);
        if (!initialMaterial && data.length > 0) {
          setSelectedMaterialId(String(data[0].id));
          setPassageText(getMaterialPassage(data[0]));
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [initialMaterial]);

  // Update when navigated from a Study Library card's "Audio" button
  useEffect(() => {
    if (initialMaterial) {
      stopSpeech();
      setSelectedMaterialId(String(initialMaterial.id));
      setPassageText(getMaterialPassage(initialMaterial));
      setActiveHighlightIndex(0);
      setStatusMessage(`Loaded "${initialMaterial.title}" for audio read-aloud.`);
    }
  }, [initialMaterial]);

  // Load browser speech synthesis voices
  useEffect(() => {
    if (!speechSupported) return undefined;

    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices() || [];
      const englishVoices = available.filter((v) => /^en/i.test(v.lang));
      const list = englishVoices.length > 0 ? englishVoices : available;
      setVoices(list);
      if (list.length > 0) {
        setSelectedVoiceUri((prev) => prev || list[0].voiceURI);
      }
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;

    return () => {
      clearFallbackTimer();
      window.speechSynthesis.cancel();
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [speechSupported]);

  const getSelectedVoice = () =>
    voices.find((v) => v.voiceURI === selectedVoiceUri) || null;

  const speakSingleWord = (index) => {
    const token = wordTokens[index];
    if (!token) return;
    setActiveHighlightIndex(index);

    if (!speechSupported) {
      setStatusMessage('Your browser does not support Web Speech synthesis.');
      return;
    }

    stopSpeech();
    const cleanWord = token.word.replace(/^[^\w]+|[^\w]+$/g, '') || token.word;
    const utterance = new window.SpeechSynthesisUtterance(cleanWord);
    utterance.rate = playbackSpeed;
    utterance.lang = 'en-US';
    const voice = getSelectedVoice();
    if (voice) utterance.voice = voice;

    setStatusMessage(`Pronouncing "${cleanWord}" at ${playbackSpeed}x speed.`);
    window.speechSynthesis.speak(utterance);
  };

  const handlePlay = (startIndex = 0) => {
    const cleanText = passageText.trim();
    if (!cleanText || wordTokens.length === 0) {
      setStatusMessage('Enter or select a study passage to read aloud.');
      return;
    }

    if (!speechSupported) {
      setStatusMessage(
        'Audio playback requires a browser with Web Speech API (Chrome, Edge, Safari, or Firefox).'
      );
      return;
    }

    // Resume if paused
    if (isPaused && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
      setIsPlaying(true);
      setStatusMessage('Resumed audio read-aloud.');
      return;
    }

    stopSpeech();

    const safeStart = Math.max(0, Math.min(startIndex, wordTokens.length - 1));
    const startOffset = wordTokens[safeStart].start;
    const sliceText = passageText.slice(startOffset);

    const utterance = new window.SpeechSynthesisUtterance(sliceText);
    utterance.rate = playbackSpeed;
    utterance.lang = 'en-US';
    const voice = getSelectedVoice();
    if (voice) utterance.voice = voice;

    boundarySeenRef.current = false;
    setActiveHighlightIndex(safeStart);
    setIsPlaying(true);
    setIsPaused(false);
    setStatusMessage(`Reading aloud at ${playbackSpeed}x speed...`);

    utterance.onboundary = (event) => {
      if (typeof event.charIndex !== 'number') return;
      boundarySeenRef.current = true;
      clearFallbackTimer();
      const absoluteChar = startOffset + event.charIndex;
      const foundIndex = wordTokens.findIndex(
        (t) => absoluteChar >= t.start && absoluteChar <= t.end
      );
      if (foundIndex !== -1) {
        setActiveHighlightIndex(foundIndex);
      }
    };

    utterance.onend = () => {
      clearFallbackTimer();
      setIsPlaying(false);
      setIsPaused(false);
      setStatusMessage('Finished reading the study passage.');
    };

    utterance.onerror = (event) => {
      clearFallbackTimer();
      setIsPlaying(false);
      setIsPaused(false);
      if (event.error !== 'interrupted' && event.error !== 'canceled') {
        setStatusMessage(`Audio playback error: ${event.error || 'unknown error'}.`);
      }
    };

    window.speechSynthesis.speak(utterance);

    // Fallback word highlighter in case a voice does not emit boundary events
    const approxMsPerWord = Math.round(370 / playbackSpeed);
    let currentIdx = safeStart;
    fallbackTimerRef.current = setInterval(() => {
      if (boundarySeenRef.current || window.speechSynthesis.paused) return;
      currentIdx += 1;
      if (currentIdx >= wordTokens.length) {
        clearFallbackTimer();
        return;
      }
      setActiveHighlightIndex(currentIdx);
    }, approxMsPerWord);
  };

  const handlePause = () => {
    if (!speechSupported || !isPlaying) return;
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      setIsPlaying(false);
      setStatusMessage('Audio paused. Click Play to resume.');
    }
  };

  const handleMaterialChange = (e) => {
    const id = e.target.value;
    stopSpeech();
    setSelectedMaterialId(id);
    setActiveHighlightIndex(0);
    if (!id) return;
    const chosen = materials.find((m) => String(m.id) === String(id));
    if (chosen) {
      setPassageText(getMaterialPassage(chosen));
      setStatusMessage(`Loaded "${chosen.title}". Click Play Read-Aloud to listen.`);
    }
  };

  const handleSpeedChange = (nextSpeed) => {
    setPlaybackSpeed(nextSpeed);
    if (isPlaying) {
      handlePlay(activeHighlightIndex);
    }
  };

  return (
    <div>
      <section className="hero-section">
        <div className="hero-grid">
          <div className="hero-content">
            <span className="hero-badge">Web Speech API &bull; Synchronized Audio Read-Aloud</span>
            <h1>AI Audio Explanations &amp; Read-Aloud Sync</h1>
            <p className="hero-lead">
              Listening while following highlighted text engages both visual and auditory pathways
              simultaneously. Choose any study material from our SQL library, press{' '}
              <strong>Play Read-Aloud</strong>, or click any word to hear it pronounced immediately.
            </p>
          </div>
          <div className="hero-visual">
            <img
              src="/images/audio-learning-headset.svg"
              alt="Illustration of headphones and synchronized audio soundwaves"
              width="480"
              height="340"
            />
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="form-panel">
          <div className="section-header">
            <div>
              <span className="section-tag">Live Browser Text-to-Speech</span>
              <h2>Synchronized Read-Aloud Player</h2>
            </div>
            <div className="cta-group" style={{ marginTop: 0 }}>
              {[0.75, 1.0, 1.25].map((speed) => (
                <button
                  key={speed}
                  type="button"
                  className={`btn btn-sm ${
                    playbackSpeed === speed ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => handleSpeedChange(speed)}
                >
                  Speed: {speed.toFixed(speed === 1 ? 1 : 2)}x
                </button>
              ))}
            </div>
          </div>

          {!speechSupported && (
            <div className="status-banner error" role="alert">
              Web Speech Synthesis is not supported in this browser. Please open LexiLearn in
              Chrome, Edge, Safari, or Firefox to hear audio playback.
            </div>
          )}

          {statusMessage && (
            <div className="status-banner info" role="status">
              {statusMessage}
            </div>
          )}

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="audio-material-select">Choose Study Material (SQL Library)</label>
              <select
                id="audio-material-select"
                className="form-control"
                value={selectedMaterialId}
                onChange={handleMaterialChange}
              >
                <option value="">Custom passage (edit below)</option>
                {materials.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.title} ({item.subject})
                  </option>
                ))}
              </select>
            </div>

            {voices.length > 0 && (
              <div className="form-group">
                <label htmlFor="audio-voice-select">Narrator Voice</label>
                <select
                  id="audio-voice-select"
                  className="form-control"
                  value={selectedVoiceUri}
                  onChange={(e) => {
                    stopSpeech();
                    setSelectedVoiceUri(e.target.value);
                  }}
                >
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="audio-passage-input">Study Text to Read Aloud</label>
            <textarea
              id="audio-passage-input"
              rows="3"
              className="form-control"
              value={passageText}
              onChange={(e) => {
                stopSpeech();
                setSelectedMaterialId('');
                setPassageText(e.target.value);
                setActiveHighlightIndex(0);
              }}
            />
          </div>

          <div className="cta-group" style={{ marginTop: '0.75rem', marginBottom: '1.25rem' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handlePlay(isPaused ? activeHighlightIndex : 0)}
              disabled={!speechSupported || isPlaying}
            >
              {isPaused ? '▶ Resume Read-Aloud' : '▶ Play Read-Aloud'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePause}
              disabled={!speechSupported || !isPlaying}
            >
              ⏸ Pause
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                stopSpeech();
                setActiveHighlightIndex(0);
                setStatusMessage('Playback stopped.');
              }}
              disabled={!isPlaying && !isPaused}
            >
              ⏹ Stop
            </button>
          </div>

          <p className="text-muted">
            Click any word below to hear its pronunciation, or press <strong>Play Read-Aloud</strong>{' '}
            for synchronized word-by-word highlighting at <strong>{playbackSpeed}x</strong> speed:
          </p>

          <div
            style={{
              padding: '1.5rem',
              background: 'var(--bg-primary)',
              borderRadius: 'var(--radius-md)',
              border: '2px solid var(--border-color)',
              fontSize: '1.25rem',
              lineHeight: '2',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.45rem'
            }}
          >
            {wordTokens.map((token, index) => {
              const isCurrent = index === activeHighlightIndex;
              return (
                <button
                  key={`${token.word}-${index}`}
                  type="button"
                  onClick={() => speakSingleWord(index)}
                  style={{
                    padding: '0.18rem 0.55rem',
                    borderRadius: '6px',
                    border: isCurrent
                      ? '2px solid var(--brand-primary)'
                      : '1px solid transparent',
                    background: isCurrent ? 'var(--bg-tint-yellow)' : 'transparent',
                    color: 'var(--text-primary)',
                    fontWeight: isCurrent ? 800 : 500,
                    fontSize: 'inherit',
                    cursor: 'pointer'
                  }}
                >
                  {token.word}
                </button>
              );
            })}
          </div>

          <div className="cta-group" style={{ marginTop: '1.25rem' }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                const prev =
                  activeHighlightIndex > 0 ? activeHighlightIndex - 1 : wordTokens.length - 1;
                speakSingleWord(prev);
              }}
            >
              &larr; Previous Word
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const next = (activeHighlightIndex + 1) % Math.max(1, wordTokens.length);
                speakSingleWord(next);
              }}
            >
              Next Word &rarr;
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
