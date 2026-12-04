// Automated Endterm Stage II Test Suite (Node built-in test runner: `npm test`)
// Covers: Registration, Valid Login, Wrong Password, Missing/Invalid Token,
// Protected Actions & RBAC (2 roles), 4+ Validation/Error Cases, SQL CRUD Flow,
// and External Dictionary API + AI Service Failure Cases.

process.env.DB_FILE = ':memory:';
process.env.DATABASE_URL = '';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_endterm_suite_2026';
process.env.JWT_EXPIRES_IN = '1h';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { startServer } = require('../server');
const { closeDb, query } = require('../db');
const { lookupWord, ExternalApiError } = require('../dictionaryService');

let server;
let baseUrl;
let studentToken;
let instructorToken;

test.before(async () => {
  server = await startServer(0);
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDb();
});

async function request(path, options = {}) {
  const { method = 'GET', token, body, rawBody, headers = {} } = options;
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined
  });

  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// ==================== 1. AUTHENTICATION & SECURITY ====================

test('1. Registration: creates user in SQL DB with bcrypt hash and returns JWT (201)', async () => {
  const res = await request('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Test Learner',
      email: 'newlearner@lexilearn.edu',
      password: 'Password123!',
      birthday: '2003-04-15',
      preferredMode: 'Both (Dual-Coding)',
      role: 'student'
    }
  });

  assert.equal(res.status, 201);
  assert.ok(res.data.token, 'JWT token should be returned');
  assert.equal(res.data.user.email, 'newlearner@lexilearn.edu');
  assert.equal(res.data.user.role, 'student');
  assert.equal(res.data.user.password_hash, undefined, 'password_hash must never be exposed');

  // Verify password was stored as a bcrypt hash in SQL, never plaintext
  const dbRow = await query('SELECT password_hash FROM users WHERE email = $1', [
    'newlearner@lexilearn.edu'
  ]);
  assert.equal(dbRow.rows.length, 1);
  assert.match(dbRow.rows[0].password_hash, /^\$2[ab]\$10\$/);
  assert.notEqual(dbRow.rows[0].password_hash, 'Password123!');

  // Duplicate email should fail with 409 Conflict
  const dup = await request('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: 'Duplicate Learner',
      email: 'newlearner@lexilearn.edu',
      password: 'Password123!',
      birthday: '2003-04-15',
      preferredMode: 'Both (Dual-Coding)'
    }
  });
  assert.equal(dup.status, 409);
});

test('2. Valid login: authenticates student & instructor and issues signed JWT (200)', async () => {
  const studentRes = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@lexilearn.edu', password: 'Student123!' }
  });
  assert.equal(studentRes.status, 200);
  assert.ok(studentRes.data.token);
  assert.equal(studentRes.data.user.role, 'student');
  studentToken = studentRes.data.token;

  const decoded = jwt.verify(studentToken, process.env.JWT_SECRET);
  assert.equal(decoded.userId, studentRes.data.user.id);
  assert.equal(decoded.role, 'student');

  const instructorRes = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'instructor@lexilearn.edu', password: 'Instructor123!' }
  });
  assert.equal(instructorRes.status, 200);
  assert.equal(instructorRes.data.user.role, 'instructor');
  instructorToken = instructorRes.data.token;
});

test('3. Wrong password: rejects invalid credentials with 401 Unauthorized', async () => {
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@lexilearn.edu', password: 'WrongPassword999!' }
  });

  assert.equal(res.status, 401);
  assert.match(res.data.error, /invalid email or password/i);
});

test('4. Missing & invalid Bearer token: blocks protected routes with 401 Unauthorized', async () => {
  const missingMe = await request('/api/auth/me');
  assert.equal(missingMe.status, 401);

  const missingCreate = await request('/api/materials', {
    method: 'POST',
    body: {
      title: 'Unauthorized Module',
      subject: 'Biology 101',
      readingLevel: 'Beginner',
      estimatedMinutes: 10
    }
  });
  assert.equal(missingCreate.status, 401);

  const invalidToken = await request('/api/auth/me', {
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalid.signature'
  });
  assert.equal(invalidToken.status, 401);
});

test('5. Protected actions & 2-role RBAC (student vs instructor)', async () => {
  // Both roles can access GET /api/auth/me
  const meRes = await request('/api/auth/me', { token: studentToken });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.user.email, 'student@lexilearn.edu');

  // Student is denied on instructor-only route GET /api/auth/users (403)
  const studentUsersRes = await request('/api/auth/users', { token: studentToken });
  assert.equal(studentUsersRes.status, 403);

  // Instructor is allowed on GET /api/auth/users (200)
  const instructorUsersRes = await request('/api/auth/users', { token: instructorToken });
  assert.equal(instructorUsersRes.status, 200);
  assert.ok(instructorUsersRes.data.users.length >= 3);
});

// ==================== 2. DATABASE CRUD FLOW ====================

test('6. Complete SQL database CRUD flow (Create -> Read -> Update PUT & PATCH -> RBAC Delete)', async () => {
  // CREATE (with valid student JWT)
  const created = await request('/api/materials', {
    method: 'POST',
    token: studentToken,
    body: {
      title: 'Photosynthesis Light Reactions',
      subject: 'Biology 101',
      readingLevel: 'Beginner',
      estimatedMinutes: 14,
      isSimplified: true,
      audioAvailable: false,
      excerpt: 'Chloroplasts absorb sunlight and convert water and carbon dioxide into glucose and oxygen.'
    }
  });
  assert.equal(created.status, 201);
  const materialId = created.data.id;
  assert.ok(Number.isInteger(materialId));
  assert.equal(created.data.title, 'Photosynthesis Light Reactions');

  // READ single
  const fetched = await request(`/api/materials/${materialId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.title, 'Photosynthesis Light Reactions');

  // UPDATE (PUT)
  const updated = await request(`/api/materials/${materialId}`, {
    method: 'PUT',
    token: studentToken,
    body: {
      title: 'Photosynthesis & Calvin Cycle',
      subject: 'Biology 101',
      readingLevel: 'Intermediate',
      estimatedMinutes: 20,
      isSimplified: true,
      audioAvailable: false
    }
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.title, 'Photosynthesis & Calvin Cycle');
  assert.equal(updated.data.readingLevel, 'Intermediate');

  // PARTIAL UPDATE (PATCH)
  const patched = await request(`/api/materials/${materialId}`, {
    method: 'PATCH',
    token: studentToken,
    body: { audioAvailable: true }
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.audioAvailable, true);

  // DELETE as student -> 403 Forbidden (role protection!)
  const studentDelete = await request(`/api/materials/${materialId}`, {
    method: 'DELETE',
    token: studentToken
  });
  assert.equal(studentDelete.status, 403);

  // DELETE as instructor -> 200 OK
  const instructorDelete = await request(`/api/materials/${materialId}`, {
    method: 'DELETE',
    token: instructorToken
  });
  assert.equal(instructorDelete.status, 200);

  // Verify deleted from SQL DB -> 404
  const afterDelete = await request(`/api/materials/${materialId}`);
  assert.equal(afterDelete.status, 404);
});

// ==================== 3. API VALIDATION & ERROR CASES ====================

test('7. Validation error #1: invalid material payload (short title & invalid readingLevel -> 400)', async () => {
  const res = await request('/api/materials', {
    method: 'POST',
    token: instructorToken,
    body: {
      title: 'Hi',
      subject: '',
      readingLevel: 'Expert',
      estimatedMinutes: 500
    }
  });
  assert.equal(res.status, 400);
  assert.ok(Array.isArray(res.data.details));
  assert.ok(res.data.details.length >= 3);
});

test('8. Validation error #2: invalid word parameter (digits -> 400) & non-numeric material ID (400)', async () => {
  const badWord = await request('/api/words/12345');
  assert.equal(badWord.status, 400);
  assert.match(badWord.data.error, /english letters/i);

  const badId = await request('/api/materials/not-a-number');
  assert.equal(badId.status, 400);
});

test('9. Validation error #3: AI request text too short (< 20 chars -> 400) & malformed JSON (400)', async () => {
  const shortAi = await request('/api/ai/simplify', {
    method: 'POST',
    body: { text: 'Too short', mode: 'simplify' }
  });
  assert.equal(shortAi.status, 400);
  assert.match(shortAi.data.error, /at least 20 characters/i);

  const badJson = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    rawBody: '{"email": "broken"'
  });
  assert.equal(badJson.status, 400);
  assert.match(badJson.data.error, /invalid json/i);
});

test('10. Error case #4: non-existent resource & unknown route return clean JSON 404', async () => {
  const missingMat = await request('/api/materials/999999');
  assert.equal(missingMat.status, 404);

  const unknownRoute = await request('/api/does-not-exist');
  assert.equal(unknownRoute.status, 404);
});

// ==================== 4. EXTERNAL API / AI FAILURE CASES ====================

test('11. External API failure case: Dictionary API unreachable (502), timeout (504), and not found (404)', async () => {
  // Network outage -> 502 Bad Gateway
  await assert.rejects(
    () =>
      lookupWord('unreachableword', async () => {
        throw new Error('ECONNREFUSED');
      }),
    (err) => err instanceof ExternalApiError && err.status === 502
  );

  // Timeout -> 504 Gateway Timeout
  await assert.rejects(
    () =>
      lookupWord('timeoutword', async () => {
        const abortErr = new Error('aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }),
    (err) => err instanceof ExternalApiError && err.status === 504
  );

  // Word not found -> 404 Not Found
  await assert.rejects(
    () =>
      lookupWord('notarealwordxyz', async () => ({
        status: 404,
        ok: false
      })),
    (err) => err instanceof ExternalApiError && err.status === 404
  );
});

test('12. AI service failure case: missing HF_API_TOKEN in hosted mode returns 503 Service Unavailable', async () => {
  const prevProvider = process.env.AI_PROVIDER;
  const prevToken = process.env.HF_API_TOKEN;
  process.env.AI_PROVIDER = 'huggingface';
  process.env.HF_API_TOKEN = '';

  // Load fresh copy of aiService with hosted mode & empty token
  delete require.cache[require.resolve('../aiService')];
  const freshAi = require('../aiService');

  await assert.rejects(
    () =>
      freshAi.simplifyStudyText({
        text: 'Mitochondria generate cellular energy through oxidative phosphorylation.',
        mode: 'simplify'
      }),
    (err) => err instanceof freshAi.AiServiceError && err.status === 503
  );

  process.env.AI_PROVIDER = prevProvider || 'transformers';
  process.env.HF_API_TOKEN = prevToken || '';
  delete require.cache[require.resolve('../aiService')];
});
