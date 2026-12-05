require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');

const { initDb, query, getDbInfo, formatUser, formatMaterial } = require('./db');
const { signAuthToken, authenticateToken, requireRole } = require('./authMiddleware');
const {
  validateIdParam,
  validateRegisterPayload,
  validateLoginPayload,
  validateMaterialPayload,
  validateMaterialPatch,
  validateWordParam,
  validateAiRequest
} = require('./validators');
const { lookupWord, ExternalApiError } = require('./dictionaryService');
const { simplifyStudyText, getAiInfo, AiServiceError } = require('./aiService');
const { synthesizeEnglishSpeech, TtsServiceError } = require('./ttsService');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware: Enable CORS for configured frontend origins + local Vite ports
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(normalized) ||
        /^http:\/\/(localhost|127\.0\.0\.1):517\d$/.test(normalized)
      ) {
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

// Ensure SQL database is initialized before handling API requests
app.use('/api', async (req, res, next) => {
  try {
    await initDb();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(503).json({ error: 'Database is currently unavailable.' });
  }
});

const MATERIAL_SELECT_SQL = `
  SELECT
    m.id,
    m.title,
    m.subject,
    m.reading_level,
    m.estimated_minutes,
    m.is_simplified,
    m.audio_available,
    m.excerpt,
    m.created_by,
    m.created_at,
    u.full_name AS created_by_name
  FROM materials m
  LEFT JOIN users u ON m.created_by = u.id
`;

// ==================== HEALTH & INFO ====================

app.get('/api/status', (req, res) => {
  res.json({
    status: 'ok',
    database: getDbInfo()
  });
});

app.get('/api/hello', (req, res) => {
  res.json({ message: 'Hello from LexiLearn API' });
});

// ==================== AUTHENTICATION & ROLES (JWT + SQL + bcrypt) ====================

// Register a new learner or instructor in SQL database
app.post('/api/auth/register', async (req, res, next) => {
  try {
    const validation = validateRegisterPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0],
        details: validation.errors
      });
    }

    const { fullName, email, password, birthday, preferredMode, role } = validation.sanitized;

    const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({
        error: `An account with email "${email}" already exists.`
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const createdAt = new Date().toISOString();

    const inserted = await query(
      `INSERT INTO users (full_name, email, password_hash, role, birthday, preferred_mode, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, full_name, email, role, birthday, preferred_mode, created_at`,
      [fullName, email, passwordHash, role, birthday, preferredMode, createdAt]
    );

    const user = formatUser(inserted.rows[0]);
    const token = signAuthToken(user);

    return res.status(201).json({
      message: 'Registration successful.',
      token,
      user
    });
  } catch (err) {
    return next(err);
  }
});

// Login using SQL database and bcrypt password comparison, issuing a signed JWT
app.post('/api/auth/login', async (req, res, next) => {
  try {
    const validation = validateLoginPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0],
        details: validation.errors
      });
    }

    const { email, password } = validation.sanitized;
    const found = await query(
      `SELECT id, full_name, email, password_hash, role, birthday, preferred_mode, created_at
       FROM users
       WHERE email = $1`,
      [email]
    );

    if (found.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const userRow = found.rows[0];
    const passwordMatches = await bcrypt.compare(password, userRow.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = formatUser(userRow);
    const token = signAuthToken(user);

    return res.json({
      message: 'Login successful.',
      token,
      user
    });
  } catch (err) {
    return next(err);
  }
});

// Protected route #1: Current authenticated user's profile
app.get('/api/auth/me', authenticateToken, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, full_name, email, role, birthday, preferred_mode, created_at
       FROM users
       WHERE id = $1`,
      [req.user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Authenticated user account no longer exists.' });
    }

    return res.json({ user: formatUser(result.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

// Protected route #2 (Instructor role only): List all registered users without password hashes
app.get(
  '/api/auth/users',
  authenticateToken,
  requireRole('instructor'),
  async (req, res, next) => {
    try {
      const result = await query(
        `SELECT id, full_name, email, role, birthday, preferred_mode, created_at
         FROM users
         ORDER BY id ASC`
      );
      return res.json({
        count: result.rows.length,
        users: result.rows.map(formatUser)
      });
    } catch (err) {
      return next(err);
    }
  }
);

// ==================== STUDY MATERIALS SQL CRUD ====================

// Public READ: List materials with optional ?search=... query filtering
async function handleGetMaterials(req, res, next) {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    if (!search) {
      const result = await query(`${MATERIAL_SELECT_SQL} ORDER BY m.id DESC`);
      return res.json(result.rows.map(formatMaterial));
    }

    const pattern = `%${search}%`;
    const result = await query(
      `${MATERIAL_SELECT_SQL}
       WHERE LOWER(m.title) LIKE $1
          OR LOWER(m.subject) LIKE $2
          OR LOWER(m.reading_level) LIKE $3
       ORDER BY m.id DESC`,
      [pattern, pattern, pattern]
    );

    return res.json(result.rows.map(formatMaterial));
  } catch (err) {
    return next(err);
  }
}

app.get('/api/materials', handleGetMaterials);
app.get('/api/items', handleGetMaterials);

// Public READ single material by ID
app.get('/api/materials/:id', async (req, res, next) => {
  try {
    const idCheck = validateIdParam(req.params.id);
    if (!idCheck.valid) {
      return res.status(400).json({ error: idCheck.error });
    }

    const result = await query(`${MATERIAL_SELECT_SQL} WHERE m.id = $1`, [idCheck.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: `Study material with id "${idCheck.id}" not found.` });
    }

    return res.json(formatMaterial(result.rows[0]));
  } catch (err) {
    return next(err);
  }
});

// Protected CREATE: Authenticated student or instructor can create a study material
app.post('/api/materials', authenticateToken, async (req, res, next) => {
  try {
    const validation = validateMaterialPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0],
        details: validation.errors
      });
    }

    const m = validation.sanitized;
    const createdAt = new Date().toISOString();

    const inserted = await query(
      `INSERT INTO materials
        (title, subject, reading_level, estimated_minutes, is_simplified, audio_available, excerpt, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        m.title,
        m.subject,
        m.readingLevel,
        m.estimatedMinutes,
        m.isSimplified,
        m.audioAvailable,
        m.excerpt,
        req.user.userId,
        createdAt
      ]
    );

    const createdId = inserted.rows[0].id;
    const full = await query(`${MATERIAL_SELECT_SQL} WHERE m.id = $1`, [createdId]);
    return res.status(201).json(formatMaterial(full.rows[0]));
  } catch (err) {
    return next(err);
  }
});

// Protected UPDATE (PUT): Authenticated student or instructor can update a study material
app.put('/api/materials/:id', authenticateToken, async (req, res, next) => {
  try {
    const idCheck = validateIdParam(req.params.id);
    if (!idCheck.valid) {
      return res.status(400).json({ error: idCheck.error });
    }

    const existing = await query('SELECT id, excerpt FROM materials WHERE id = $1', [idCheck.id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: `Study material with id "${idCheck.id}" not found.` });
    }

    const validation = validateMaterialPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0],
        details: validation.errors
      });
    }

    const m = validation.sanitized;
    const nextExcerpt =
      req.body.excerpt !== undefined ? m.excerpt : existing.rows[0].excerpt || '';

    await query(
      `UPDATE materials
       SET title = $1,
           subject = $2,
           reading_level = $3,
           estimated_minutes = $4,
           is_simplified = $5,
           audio_available = $6,
           excerpt = $7
       WHERE id = $8`,
      [
        m.title,
        m.subject,
        m.readingLevel,
        m.estimatedMinutes,
        m.isSimplified,
        m.audioAvailable,
        nextExcerpt,
        idCheck.id
      ]
    );

    const updated = await query(`${MATERIAL_SELECT_SQL} WHERE m.id = $1`, [idCheck.id]);
    return res.json(formatMaterial(updated.rows[0]));
  } catch (err) {
    return next(err);
  }
});

// Protected PARTIAL UPDATE (PATCH): Toggle flags or update specific fields
app.patch('/api/materials/:id', authenticateToken, async (req, res, next) => {
  try {
    const idCheck = validateIdParam(req.params.id);
    if (!idCheck.valid) {
      return res.status(400).json({ error: idCheck.error });
    }

    const existing = await query('SELECT id FROM materials WHERE id = $1', [idCheck.id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: `Study material with id "${idCheck.id}" not found.` });
    }

    const validation = validateMaterialPatch(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], details: validation.errors });
    }

    const columnMap = {
      title: 'title',
      subject: 'subject',
      readingLevel: 'reading_level',
      estimatedMinutes: 'estimated_minutes',
      isSimplified: 'is_simplified',
      audioAvailable: 'audio_available',
      excerpt: 'excerpt'
    };

    const setClauses = [];
    const values = [];
    let paramIndex = 1;

    for (const [key, val] of Object.entries(validation.changes)) {
      const col = columnMap[key];
      if (!col) continue;
      setClauses.push(`${col} = $${paramIndex}`);
      values.push(val);
      paramIndex += 1;
    }

    values.push(idCheck.id);
    await query(
      `UPDATE materials SET ${setClauses.join(', ')} WHERE id = $${paramIndex}`,
      values
    );

    const updated = await query(`${MATERIAL_SELECT_SQL} WHERE m.id = $1`, [idCheck.id]);
    return res.json(formatMaterial(updated.rows[0]));
  } catch (err) {
    return next(err);
  }
});

// Protected DELETE (Instructor role required): Demonstrates RBAC on destructive CRUD operations
app.delete(
  '/api/materials/:id',
  authenticateToken,
  requireRole('instructor'),
  async (req, res, next) => {
    try {
      const idCheck = validateIdParam(req.params.id);
      if (!idCheck.valid) {
        return res.status(400).json({ error: idCheck.error });
      }

      const existing = await query('SELECT id, title FROM materials WHERE id = $1', [idCheck.id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: `Study material with id "${idCheck.id}" not found.` });
      }

      await query('DELETE FROM materials WHERE id = $1', [idCheck.id]);
      return res.json({
        message: 'Study material deleted.',
        id: idCheck.id
      });
    } catch (err) {
      return next(err);
    }
  }
);

// ==================== EXTERNAL PUBLIC API (Free Dictionary API) ====================

app.get('/api/words/suggestions', async (req, res, next) => {
  try {
    const result = await query('SELECT title FROM materials ORDER BY id DESC');
    const seen = new Set();
    for (const row of result.rows) {
      for (const token of String(row.title || '').split(/[^A-Za-z]+/)) {
        if (token.length >= 8) seen.add(token.toLowerCase());
      }
    }
    return res.json({ words: Array.from(seen).slice(0, 8) });
  } catch (err) {
    return next(err);
  }
});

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

// ==================== NATIVE ENGLISH AUDIO TTS ====================

app.get('/api/audio/tts', async (req, res) => {
  const text = typeof req.query.text === 'string' ? req.query.text.trim() : '';
  const accent = typeof req.query.accent === 'string' ? req.query.accent.trim() : 'en-US';

  if (!text) {
    return res.status(400).json({ error: 'Query parameter "text" is required.' });
  }

  try {
    const audioBuffer = await synthesizeEnglishSpeech({ text, accent });
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=900');
    return res.send(audioBuffer);
  } catch (err) {
    if (err instanceof TtsServiceError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Unexpected TTS error:', err);
    return res.status(500).json({ error: 'Unexpected audio synthesis error.' });
  }
});

// ==================== AI FEATURE (Transformers.js / Hugging Face) ====================

app.get('/api/ai/info', (req, res) => {
  res.json(getAiInfo());
});

app.post('/api/ai/simplify', async (req, res) => {
  const check = validateAiRequest(req.body);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }

  const { materialId, mode } = check.sanitized;
  let { text } = check.sanitized;
  let material = null;

  if (materialId) {
    const idCheck = validateIdParam(materialId);
    if (!idCheck.valid) {
      return res.status(400).json({ error: idCheck.error });
    }

    const found = await query(`${MATERIAL_SELECT_SQL} WHERE m.id = $1`, [idCheck.id]);
    if (found.rows.length === 0) {
      return res.status(404).json({ error: `Study material with id "${idCheck.id}" not found.` });
    }
    material = formatMaterial(found.rows[0]);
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

// Optional: Serve built React frontend in single-service cloud deployments
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Error handler (e.g. malformed JSON body -> 400, CORS -> 403, unexpected -> 500)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body contains invalid JSON.' });
  }
  if (err.message && err.message.includes('not allowed by CORS')) {
    return res.status(403).json({ error: err.message });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error.' });
});

async function startServer(port = PORT) {
  await initDb();
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      console.log(
        `LexiLearn API server running on http://localhost:${port} (DB: ${getDbInfo().client})`
      );
      resolve(server);
    });
  });
}

if (require.main === module) {
  if (!process.env.JWT_SECRET) {
    console.error('FATAL: JWT_SECRET environment variable is required. Copy server/.env.example to server/.env.');
    process.exit(1);
  }
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = { app, startServer };
