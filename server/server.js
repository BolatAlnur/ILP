require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { initialMaterials } = require('./data');
const {
  validateMaterialPayload,
  validateMaterialPatch,
  validateWordParam,
  validateAiRequest
} = require('./validators');
const { lookupWord, ExternalApiError } = require('./dictionaryService');
const { simplifyStudyText, getAiInfo, AiServiceError } = require('./aiService');

const app = express();
const PORT = process.env.PORT || 3000;

// In-memory store initialized from custom CommonJS module
let materials = initialMaterials.map((item) => ({ ...item }));

// Middleware: Enable CORS for Vite frontend (5173 or fallback ports like 5174) and parse JSON
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):517\d$/.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    }
  })
);
app.use(express.json());

// Logging middleware: logs HTTP method and path on every request
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// 1. Health / Status endpoint
app.get('/api/status', (req, res) => {
  res.json({ status: 'ok' });
});

// 2. Hello endpoint
app.get('/api/hello', (req, res) => {
  res.json({ message: 'Hello from LexiLearn API' });
});

// 3. List materials with optional ?search=... query filtering by title or subject/topic
function handleGetMaterials(req, res) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  if (!search) {
    return res.json(materials);
  }

  const filtered = materials.filter(
    (item) =>
      item.title.toLowerCase().includes(search) ||
      item.subject.toLowerCase().includes(search) ||
      item.readingLevel.toLowerCase().includes(search)
  );

  return res.json(filtered);
}

app.get('/api/materials', handleGetMaterials);
app.get('/api/items', handleGetMaterials);

// 4. Get single material by ID using .find()
app.get('/api/materials/:id', (req, res) => {
  const targetId = req.params.id;
  const found = materials.find((item) => String(item.id) === String(targetId));

  if (!found) {
    return res.status(404).json({ error: `Study material with id "${targetId}" not found.` });
  }

  return res.json(found);
});

// 5. Create new material with validation and unique Date.now() ID
app.post('/api/materials', (req, res) => {
  const validation = validateMaterialPayload(req.body);

  if (!validation.valid) {
    return res.status(400).json({
      error: validation.errors[0],
      details: validation.errors
    });
  }

  const newMaterial = {
    id: Date.now(),
    ...validation.sanitized
  };

  materials = [newMaterial, ...materials];
  return res.status(201).json(newMaterial);
});

// 6. Update existing material by ID
app.put('/api/materials/:id', (req, res) => {
  const targetId = req.params.id;
  const existing = materials.find((item) => String(item.id) === String(targetId));

  if (!existing) {
    return res.status(404).json({ error: `Study material with id "${targetId}" not found.` });
  }

  const validation = validateMaterialPayload(req.body);
  if (!validation.valid) {
    return res.status(400).json({
      error: validation.errors[0],
      details: validation.errors
    });
  }

  const updatedMaterial = {
    ...existing,
    ...validation.sanitized
  };

  materials = materials.map((item) =>
    String(item.id) === String(targetId) ? updatedMaterial : item
  );

  return res.json(updatedMaterial);
});

// 7. Delete material by ID using .filter()
app.delete('/api/materials/:id', (req, res) => {
  const targetId = req.params.id;
  const exists = materials.some((item) => String(item.id) === String(targetId));

  if (!exists) {
    return res.status(404).json({ error: `Study material with id "${targetId}" not found.` });
  }

  materials = materials.filter((item) => String(item.id) !== String(targetId));
  return res.json({ message: 'Study material deleted.', id: targetId });
});

// 8. Partial update (PATCH) — change only the provided fields, e.g. toggle audio/simplified flags
app.patch('/api/materials/:id', (req, res) => {
  const targetId = req.params.id;
  const existing = materials.find((item) => String(item.id) === String(targetId));

  if (!existing) {
    return res.status(404).json({ error: `Study material with id "${targetId}" not found.` });
  }

  const validation = validateMaterialPatch(req.body);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.errors[0], details: validation.errors });
  }

  const updatedMaterial = { ...existing, ...validation.changes };
  materials = materials.map((item) =>
    String(item.id) === String(targetId) ? updatedMaterial : item
  );

  return res.json(updatedMaterial);
});

// 9. Suggested words: long/difficult words taken from our own study material titles
app.get('/api/words/suggestions', (req, res) => {
  const seen = new Set();
  for (const item of materials) {
    for (const token of item.title.split(/[^A-Za-z]+/)) {
      if (token.length >= 8) seen.add(token.toLowerCase());
    }
  }
  res.json({ words: Array.from(seen).slice(0, 8) });
});

// 10. External public API (Free Dictionary API) — called from the backend, trimmed response
app.get('/api/words/:word', async (req, res) => {
  const check = validateWordParam(req.params.word);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }

  try {
    const result = await lookupWord(check.word);
    return res.json(result);
  } catch (err) {
    if (err instanceof ExternalApiError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Unexpected dictionary error:', err);
    return res.status(500).json({ error: 'Unexpected server error.' });
  }
});

// 11. AI feature metadata (safe public info — never exposes tokens)
app.get('/api/ai/info', (req, res) => {
  res.json(getAiInfo());
});

// 12. AI study text simplifier / summarizer / explainer (Part 3 — Transformers.js or HF Inference)
app.post('/api/ai/simplify', async (req, res) => {
  const check = validateAiRequest(req.body);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }

  const { materialId, mode } = check.sanitized;
  let { text } = check.sanitized;
  let material = null;

  if (materialId) {
    material = materials.find((item) => String(item.id) === String(materialId));
    if (!material) {
      return res.status(404).json({ error: `Study material with id "${materialId}" not found.` });
    }
    if (!text) {
      text =
        material.excerpt ||
        `${material.title} is a ${material.readingLevel.toLowerCase()} level university study module in ${material.subject} taking approximately ${material.estimatedMinutes} minutes to complete.`;
    }
  }

  try {
    const result = await simplifyStudyText({ text, mode, material });
    return res.json(result);
  } catch (err) {
    if (err instanceof AiServiceError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Unexpected AI error:', err);
    return res.status(500).json({ error: 'Unexpected AI processing error.' });
  }
});

// Unknown API routes -> JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.originalUrl} not found.` });
});

// Error handler (e.g. malformed JSON body -> 400 instead of an HTML stack trace)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body contains invalid JSON.' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`LexiLearn Express API server running on http://localhost:${PORT}`);
});
