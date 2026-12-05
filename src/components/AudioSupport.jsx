import React, { useState, useEffect, useRef, useMemo } from 'react';
import { API_BASE_URL } from '../api';

const DEFAULT_PASSAGE =
  'Cellular respiration converts glucose into usable ATP energy inside the mitochondria. Listening while following highlighted text helps readers with dyslexia stay focused and absorb academic concepts.';

const ACCENT_OPTIONS = [
  { id: 'en-US', label: 'Natural American English (US)' },
  { id: 'en-GB', label: 'Natural British English (UK)' },
  { id: 'en-AU', label: 'Natural Australian English (AU)' }
];

function getMaterialPassage(material) {
  if (!material) return DEFAULT_PASSAGE;
  if (material.excerpt) return material.excerpt;
  return `${material.title} is a ${material.readingLevel.toLowerCase()} level university study module in ${material.subject} taking approximately ${material.estimatedMinutes} minutes to complete.`;
}

function buildSegments(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return { words: [], segments: [] };

  const rawSentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  const words = [];
  const segments = [];

  for (const sentence of rawSentences) {
    const sentenceWords = sentence.split(/\s+/).filter(Boolean);
    // Keep chunks under ~160 chars for instant TTS response and smooth word sync
    let chunkWords = [];
    let chunkLen = 0;

    const flushChunk = () => {
      if (chunkWords.length === 0) return;
      const startIndex = words.length;
      chunkWords.forEach((w) => words.push(w));
      const endIndex = words.length - 1;
      segments.push({
        text: chunkWords.join(' '),
        startIndex,
        endIndex
      });
      chunkWords = [];
      chunkLen = 0;
    };

    for (const w of sentenceWords) {
      if (chunkWords.length > 0 && chunkLen + 1 + w.length > 160) {
        flushChunk();
      }
      chunkWords.push(w);
      chunkLen += (chunkLen > 0 ? 1 : 0) + w.length;
    }
    flushChunk();
  }

  return { words, segments };
}

function pickBestEnglishBrowserVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const english = voices.filter((v) => /^en[-_]/i.test(v.lang));
  if (english.length === 0) return null;

  const score = (v) => {
    const name = `${v.name} ${v.lang}`.toLowerCase();
    let s = 0;
    if (/natural|neural|online/.test(name)) s += 100;
    if (/google us english|google uk english/.test(name)) s += 90;
    if (/aria|jenny|guy|samantha|ava|daniel|libby|sonia/.test(name)) s += 70;
    if (/en-us|en_us/.test(name)) s += 20;
    if (/en-gb|en_gb/.test(name)) s += 15;
    return s;
  };

  return [...english].sort((a, b) => score(b) - score(a))[0];
}

export default function AudioSupport({ initialMaterial = null }) {
  const [materials, setMaterials] = useState([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState(
    initialMaterial ? String(initialMaterial.id) : ''
  );
  const [passageText, setPassageText] = useState(
    initialMaterial ? getMaterialPassage(initialMaterial) : DEFAULT_PASSAGE
  );
  const [accent, setAccent] = useState('en-US');
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [activeHighlightIndex, setActiveHighlightIndex] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');

  const audioRef = useRef(null);
  const playbackRunIdRef = useRef(0);
  const speedRef = useRef(playbackSpeed);
  speedRef.current = playbackSpeed;

  const { words, segments } = useMemo(() => buildSegments(passageText), [passageText]);

  const stopAllAudio = () => {
    playbackRunIdRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setIsPaused(false);
    setIsLoadingAudio(false);
  };

  // Load study materials from SQL backend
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
      stopAllAudio();
    };
  }, [initialMaterial]);

  // Update when navigated from a Study Library card's "Audio" button
  useEffect(() => {
    if (initialMaterial) {
      stopAllAudio();
      setSelectedMaterialId(String(initialMaterial.id));
      setPassageText(getMaterialPassage(initialMaterial));
      setActiveHighlightIndex(0);
      setStatusMessage(`Loaded "${initialMaterial.title}". Press Play Read-Aloud to listen.`);
    }
  }, [initialMaterial]);

  const buildTtsUrl = (textToSpeak, chosenAccent = accent) =>
    `${API_BASE_URL}/audio/tts?text=${encodeURIComponent(textToSpeak)}&accent=${encodeURIComponent(
      chosenAccent
    )}`;

  const speakFallbackBrowserEnglish = (textToSpeak) => {
    const voice = pickBestEnglishBrowserVoice();
    if (!voice) {
      setStatusMessage(
        'Could not reach native English audio server, and no native English voice is installed in this browser.'
      );
      return;
    }
    const utterance = new window.SpeechSynthesisUtterance(textToSpeak);
    utterance.voice = voice;
    utterance.lang = voice.lang || 'en-US';
    utterance.rate = speedRef.current;
    utterance.onend = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };
    window.speechSynthesis.speak(utterance);
  };

  const speakSingleWord = async (index) => {
    const rawWord = words[index];
    if (!rawWord) return;
    const cleanWord = rawWord.replace(/^[^\w'-]+|[^\w'-]+$/g, '') || rawWord;

    stopAllAudio();
    const runId = playbackRunIdRef.current;
    setActiveHighlightIndex(index);
    setIsLoadingAudio(true);
    setStatusMessage(`Pronouncing "${cleanWord}" (${accent})...`);

    try {
      const audio = new Audio(buildTtsUrl(cleanWord));
      audio.playbackRate = speedRef.current;
      audioRef.current = audio;

      audio.onplaying = () => {
        if (playbackRunIdRef.current !== runId) return;
        setIsLoadingAudio(false);
        setIsPlaying(true);
      };

      audio.onended = () => {
        if (playbackRunIdRef.current !== runId) return;
        setIsPlaying(false);
        setIsLoadingAudio(false);
        setStatusMessage(`Pronounced "${cleanWord}".`);
      };

      audio.onerror = () => {
        if (playbackRunIdRef.current !== runId) return;
        setIsLoadingAudio(false);
        setIsPlaying(false);
        speakFallbackBrowserEnglish(cleanWord);
      };

      await audio.play();
    } catch {
      if (playbackRunIdRef.current !== runId) return;
      setIsLoadingAudio(false);
      setIsPlaying(false);
      speakFallbackBrowserEnglish(cleanWord);
    }
  };

  const playSegmentAt = async (segIndex, runId) => {
    if (playbackRunIdRef.current !== runId) return;
    if (segIndex >= segments.length) {
      setIsPlaying(false);
      setIsPaused(false);
      setIsLoadingAudio(false);
      setStatusMessage('Finished reading the study passage.');
      return;
    }

    const segment = segments[segIndex];
    const segWords = words.slice(segment.startIndex, segment.endIndex + 1);
    const weights = segWords.map((w) => Math.max(2, w.length));
    const totalWeight = weights.reduce((acc, val) => acc + val, 0);

    setActiveHighlightIndex(segment.startIndex);
    setIsLoadingAudio(true);

    const audio = new Audio(buildTtsUrl(segment.text));
    audio.playbackRate = speedRef.current;
    audioRef.current = audio;

    audio.onplaying = () => {
      if (playbackRunIdRef.current !== runId) return;
      setIsLoadingAudio(false);
      setIsPlaying(true);
      setIsPaused(false);
      setStatusMessage(`Reading aloud in ${accent} at ${speedRef.current}x speed...`);
    };

    audio.ontimeupdate = () => {
      if (playbackRunIdRef.current !== runId) return;
      if (!audio.duration || Number.isNaN(audio.duration) || audio.duration <= 0) return;

      const progress = Math.min(0.999, Math.max(0, audio.currentTime / audio.duration));
      const targetWeight = progress * totalWeight;

      let cumulative = 0;
      let localIdx = segWords.length - 1;
      for (let i = 0; i < weights.length; i += 1) {
        cumulative += weights[i];
        if (targetWeight <= cumulative) {
          localIdx = i;
          break;
        }
      }
      setActiveHighlightIndex(segment.startIndex + localIdx);
    };

    audio.onended = () => {
      if (playbackRunIdRef.current !== runId) return;
      playSegmentAt(segIndex + 1, runId);
    };

    audio.onerror = () => {
      if (playbackRunIdRef.current !== runId) return;
      setIsLoadingAudio(false);
      setIsPlaying(false);
      speakFallbackBrowserEnglish(segment.text);
    };

    try {
      await audio.play();
    } catch {
      if (playbackRunIdRef.current !== runId) return;
      setIsLoadingAudio(false);
      setIsPlaying(false);
      speakFallbackBrowserEnglish(segment.text);
    }
  };

  const handlePlay = () => {
    if (segments.length === 0) {
      setStatusMessage('Enter or select a study passage to read aloud.');
      return;
    }

    // Resume paused HTML5 audio immediately
    if (isPaused && audioRef.current) {
      audioRef.current.playbackRate = speedRef.current;
      audioRef.current.play().catch(() => {});
      setIsPaused(false);
      setIsPlaying(true);
      setStatusMessage(`Resumed reading at ${speedRef.current}x speed.`);
      return;
    }

    stopAllAudio();
    const runId = playbackRunIdRef.current;
    setStatusMessage(`Loading natural ${accent} English audio...`);
    playSegmentAt(0, runId);
  };

  const handlePause = () => {
    if (audioRef.current && isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
      setIsPaused(true);
      setStatusMessage('Audio paused. Press Play to resume.');
    }
  };

  const handleSpeedChange = (nextSpeed) => {
    setPlaybackSpeed(nextSpeed);
    speedRef.current = nextSpeed;
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
    if (isPlaying) {
      setStatusMessage(`Playback speed updated to ${nextSpeed}x.`);
    }
  };

  const handleMaterialChange = (e) => {
    const id = e.target.value;
    stopAllAudio();
    setSelectedMaterialId(id);
    setActiveHighlightIndex(0);
    if (!id) return;
    const chosen = materials.find((m) => String(m.id) === String(id));
    if (chosen) {
      setPassageText(getMaterialPassage(chosen));
      setStatusMessage(`Loaded "${chosen.title}". Click Play Read-Aloud to listen.`);
    }
  };

  return (
    <div>
      <section className="hero-section">
        <div className="hero-grid">
          <div className="hero-content">
            <span className="hero-badge">Native English Cloud TTS &bull; Synchronized Read-Aloud</span>
            <h1>AI Audio Explanations &amp; Read-Aloud Sync</h1>
            <p className="hero-lead">
              Listen to crystal-clear, accent-free native English narration streamed through our
              Express backend (<code>GET /api/audio/tts</code>) with synchronized word-by-word
              highlighting. Choose any study pack from our SQL library or click any individual word
              to hear its pronunciation.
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
              <span className="section-tag">Native English Narrator (No OS Accent)</span>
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

            <div className="form-group">
              <label htmlFor="audio-accent-select">Native English Voice Accent</label>
              <select
                id="audio-accent-select"
                className="form-control"
                value={accent}
                onChange={(e) => {
                  stopAllAudio();
                  setAccent(e.target.value);
                  setStatusMessage(`Switched narrator voice to ${e.target.value}.`);
                }}
              >
                {ACCENT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="audio-passage-input">Study Text to Read Aloud</label>
            <textarea
              id="audio-passage-input"
              rows="3"
              className="form-control"
              value={passageText}
              onChange={(e) => {
                stopAllAudio();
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
              onClick={handlePlay}
              disabled={isPlaying || isLoadingAudio}
            >
              {isLoadingAudio
                ? 'Loading Voice...'
                : isPaused
                ? '▶ Resume Read-Aloud'
                : '▶ Play Read-Aloud'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePause}
              disabled={!isPlaying}
            >
              ⏸ Pause
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                stopAllAudio();
                setActiveHighlightIndex(0);
                setStatusMessage('Playback stopped.');
              }}
              disabled={!isPlaying && !isPaused && !isLoadingAudio}
            >
              ⏹ Stop
            </button>
          </div>

          <p className="text-muted">
            Click any word below to hear its native English pronunciation, or press{' '}
            <strong>Play Read-Aloud</strong> for synchronized word-by-word highlighting at{' '}
            <strong>{playbackSpeed}x</strong> speed:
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
            {words.map((word, index) => {
              const isCurrent = index === activeHighlightIndex;
              return (
                <button
                  key={`${word}-${index}`}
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
                  {word}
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
                  activeHighlightIndex > 0 ? activeHighlightIndex - 1 : words.length - 1;
                speakSingleWord(prev);
              }}
            >
              &larr; Previous Word
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const next = (activeHighlightIndex + 1) % Math.max(1, words.length);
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
