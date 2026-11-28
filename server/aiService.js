// Backend AI service for LexiLearn (Lab 6 — Part 3: AI Feature)
// Supports two approved backends configured via server/.env (never exposed to React):
//   1. AI_PROVIDER=transformers (default): local Transformers.js model (@huggingface/transformers)
//   2. AI_PROVIDER=huggingface: Hugging Face hosted Inference API using HF_API_TOKEN from server/.env

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const AI_PROVIDER = (process.env.AI_PROVIDER || 'transformers').trim().toLowerCase();
const AI_MODEL = (
  process.env.AI_MODEL ||
  (AI_PROVIDER === 'huggingface' ? 'facebook/bart-large-cnn' : 'Xenova/LaMini-Flan-T5-77M')
).trim();
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 30000;
const HF_API_TOKEN = (process.env.HF_API_TOKEN || '').trim();
const HF_INFERENCE_BASE = (
  process.env.HF_INFERENCE_URL || 'https://router.huggingface.co/hf-inference/models'
).replace(/\/+$/, '');

const VALID_MODES = ['simplify', 'summarize', 'explain'];
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map(); // key -> { data, expiresAt }

let pipelinePromise = null;
let pipelineReady = false;
let runtimeBackend = AI_PROVIDER === 'huggingface' ? 'huggingface-hosted' : 'transformers.js';

class AiServiceError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'AiServiceError';
    this.status = status;
  }
}

function getAiInfo() {
  return {
    provider: AI_PROVIDER,
    runtime: runtimeBackend,
    model: AI_MODEL,
    modes: VALID_MODES,
    ready: AI_PROVIDER === 'huggingface' ? Boolean(HF_API_TOKEN) : pipelineReady
  };
}

function buildPrompt(text, mode) {
  if (mode === 'summarize') {
    return `Summarize the following text in 2 short, clear sentences:\n${text}`;
  }
  if (mode === 'explain') {
    return `Explain the main idea of the following text in simple, plain English:\n${text}`;
  }
  // default: simplify
  return `Rewrite the following text in shorter, simpler sentences while keeping the facts accurate:\n${text}`;
}

function countWords(text) {
  const tokens = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.length;
}

function splitSentences(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractHardWords(text) {
  const seen = new Set();
  for (const token of String(text || '').split(/[^A-Za-z]+/)) {
    const clean = token.toLowerCase();
    if (clean.length >= 8) {
      seen.add(clean);
    }
    if (seen.size >= 6) break;
  }
  return Array.from(seen);
}

async function loadLocalPipeline() {
  if (pipelinePromise) return pipelinePromise;

  pipelinePromise = (async () => {
    // Try standard Node runtime first; if native onnxruntime-node fails (e.g. missing VC++ DLL on Windows),
    // automatically fall back to Transformers.js pure-WASM runtime via onnxruntime-web.
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = path.join(__dirname, '.model-cache');
      const generator = await pipeline('text2text-generation', AI_MODEL, { dtype: 'q8' });
      runtimeBackend = 'transformers.js (onnxruntime-node)';
      pipelineReady = true;
      return generator;
    } catch (nativeErr) {
      console.warn(
        '[aiService] Native onnxruntime-node unavailable, falling back to pure WASM runtime:',
        nativeErr.message
      );
    }

    const ort = require('onnxruntime-web');
    ort.env.wasm.numThreads = 1;
    const wasmDir = pathToFileURL(
      path.join(__dirname, 'node_modules', 'onnxruntime-web', 'dist') + path.sep
    ).href;
    ort.env.wasm.wasmPaths = wasmDir;
    globalThis[Symbol.for('onnxruntime')] = ort;

    const cacheDir = path.join(__dirname, '.model-cache');
    fs.mkdirSync(cacheDir, { recursive: true });

    const webEntry = path.join(
      __dirname,
      'node_modules',
      '@huggingface',
      'transformers',
      'dist',
      'transformers.web.js'
    );
    const { pipeline, env } = await import(pathToFileURL(webEntry).href);
    env.allowLocalModels = false;
    env.useBrowserCache = false;
    env.useWasmCache = false;
    if (env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.wasmPaths = wasmDir;
    }
    env.useCustomCache = true;
    env.customCache = {
      async match(req) {
        const key = typeof req === 'string' ? req : req.url;
        const fp = path.join(cacheDir, encodeURIComponent(key));
        if (!fs.existsSync(fp)) return undefined;
        return new Response(fs.readFileSync(fp));
      },
      async put(req, res) {
        const key = typeof req === 'string' ? req : req.url;
        const fp = path.join(cacheDir, encodeURIComponent(key));
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(fp, buf);
      }
    };

    const generator = await pipeline('text2text-generation', AI_MODEL, {
      dtype: 'q8',
      device: 'auto',
      session_options: { executionProviders: ['wasm'] }
    });
    runtimeBackend = 'transformers.js (wasm)';
    pipelineReady = true;
    return generator;
  })().catch((err) => {
    pipelinePromise = null;
    pipelineReady = false;
    throw err;
  });

  return pipelinePromise;
}

async function runHuggingFaceHosted(prompt, text, mode, fetchImpl = fetch) {
  if (!HF_API_TOKEN) {
    throw new AiServiceError(
      'HF_API_TOKEN is not configured in server/.env. Set HF_API_TOKEN or switch AI_PROVIDER=transformers.',
      503
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  // Summarization models like bart-large-cnn expect raw text; instruction models accept a prompt.
  const isBartStyle = /bart|pegasus/i.test(AI_MODEL);
  const inputs = isBartStyle ? text : prompt;

  let response;
  try {
    response = await fetchImpl(`${HF_INFERENCE_BASE}/${AI_MODEL}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${HF_API_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        inputs,
        parameters: {
          max_new_tokens: mode === 'summarize' ? 85 : 120,
          do_sample: false
        }
      }),
      signal: controller.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new AiServiceError('Hugging Face Inference API timed out.', 504);
    }
    throw new AiServiceError('Could not reach Hugging Face Inference API.', 502);
  } finally {
    clearTimeout(timer);
  }

  const body = await response.json().catch(() => null);
  if (response.status === 503) {
    throw new AiServiceError(
      (body && body.error) || 'Hugging Face model is warming up. Please try again in a few seconds.',
      503
    );
  }
  if (!response.ok) {
    throw new AiServiceError(
      (body && body.error) || `Hugging Face API returned status ${response.status}.`,
      502
    );
  }

  const first = Array.isArray(body) ? body[0] : body;
  const generated =
    (first && (first.summary_text || first.generated_text)) ||
    (typeof first === 'string' ? first : '');

  if (!generated || !generated.trim()) {
    throw new AiServiceError('Hugging Face API returned an empty response.', 502);
  }

  return generated.trim();
}

async function runTransformersLocal(prompt, mode) {
  let generator;
  try {
    generator = await loadLocalPipeline();
  } catch (err) {
    console.error('[aiService] Failed to load Transformers.js model:', err);
    throw new AiServiceError(
      `Failed to load local Transformers.js model "${AI_MODEL}". Check internet connection for the initial model download.`,
      503
    );
  }

  try {
    const output = await generator(prompt, {
      max_new_tokens: mode === 'summarize' ? 85 : 115,
      do_sample: false,
      repetition_penalty: 1.2
    });
    const first = Array.isArray(output) ? output[0] : output;
    const generated = first && first.generated_text ? first.generated_text.trim() : '';
    if (!generated) {
      throw new AiServiceError('Local AI model returned an empty result.', 502);
    }
    return generated;
  } catch (err) {
    if (err instanceof AiServiceError) throw err;
    console.error('[aiService] Inference failed:', err);
    throw new AiServiceError('AI text processing failed on the server.', 502);
  }
}

async function simplifyStudyText({ text, mode = 'simplify', material = null }) {
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  const cacheKey = `${AI_PROVIDER}|${AI_MODEL}|${mode}|${material ? material.id : 'custom'}|${cleanText}`;

  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, cached: true };
  }

  const prompt = buildPrompt(cleanText, mode, material || {});
  const start = Date.now();

  const generated =
    AI_PROVIDER === 'huggingface'
      ? await runHuggingFaceHosted(prompt, cleanText, mode)
      : await runTransformersLocal(prompt, mode);

  const sentences = splitSentences(generated);
  const originalWords = countWords(cleanText);
  const resultWords = countWords(generated);
  const avgWordsPerSentence = sentences.length
    ? Math.round((resultWords / sentences.length) * 10) / 10
    : resultWords;

  const data = {
    mode,
    provider: AI_PROVIDER,
    runtime: runtimeBackend,
    model: AI_MODEL,
    material: material
      ? { id: material.id, title: material.title, subject: material.subject, readingLevel: material.readingLevel }
      : null,
    result: generated,
    sentences: sentences.length > 0 ? sentences : [generated],
    hardWords: extractHardWords(cleanText),
    readability: {
      originalWords,
      resultWords,
      sentenceCount: sentences.length || 1,
      avgWordsPerSentence
    },
    durationMs: Date.now() - start
  };

  cache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
  return { ...data, cached: false };
}

module.exports = {
  simplifyStudyText,
  getAiInfo,
  AiServiceError,
  VALID_MODES
};
