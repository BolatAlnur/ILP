// SQL Database module for LexiLearn (Endterm Stage II)
// Automatically uses PostgreSQL (via `pg`) when DATABASE_URL is set (cloud deployment),
// or local SQLite (via Node's built-in `node:sqlite`) for zero-setup local development and tests.

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { initialMaterials } = require('./data');

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const USE_POSTGRES = /^postgres(ql)?:\/\//i.test(DATABASE_URL);
const RAW_DB_FILE = (process.env.DB_FILE || '').trim();
const DB_FILE =
  RAW_DB_FILE === ':memory:'
    ? ':memory:'
    : RAW_DB_FILE
    ? path.isAbsolute(RAW_DB_FILE)
      ? RAW_DB_FILE
      : path.resolve(__dirname, RAW_DB_FILE)
    : path.join(__dirname, 'data', 'lexilearn.sqlite');

const DEMO_USERS = [
  {
    fullName: 'Dr. Aidana Usser',
    email: 'instructor@lexilearn.edu',
    password: process.env.DEMO_INSTRUCTOR_PASSWORD || 'Instructor123!',
    role: 'instructor',
    birthday: '1995-05-14',
    preferredMode: 'Both (Dual-Coding)'
  },
  {
    fullName: 'Alnur Bolat',
    email: 'student@lexilearn.edu',
    password: process.env.DEMO_STUDENT_PASSWORD || 'Student123!',
    role: 'student',
    birthday: '2004-09-20',
    preferredMode: 'Text Simplification'
  }
];

let pgPool = null;
let sqliteDb = null;
let initialized = false;

function toSqliteQuery(sql, params) {
  // Convert PostgreSQL positional placeholders ($1, $2, ...) to SQLite (?)
  // Handles repeated references like $1 used twice in the same query.
  const orderedParams = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_, numStr) => {
    const idx = Number(numStr) - 1;
    let val = params[idx];
    if (typeof val === 'boolean') val = val ? 1 : 0;
    if (val === undefined) val = null;
    orderedParams.push(val);
    return '?';
  });
  return { sql: convertedSql, params: orderedParams };
}

function getClientType() {
  return USE_POSTGRES ? 'postgresql' : 'sqlite';
}

function getDbInfo() {
  return {
    client: getClientType(),
    initialized,
    storage: USE_POSTGRES ? 'cloud-postgres' : DB_FILE === ':memory:' ? 'in-memory-sqlite' : 'sqlite-file'
  };
}

async function connect() {
  if (USE_POSTGRES) {
    if (!pgPool) {
      const { Pool } = require('pg');
      const isLocal = /localhost|127\.0\.0\.1/i.test(DATABASE_URL);
      pgPool = new Pool({
        connectionString: DATABASE_URL,
        ssl: isLocal && process.env.PGSSLMODE !== 'require' ? false : { rejectUnauthorized: false }
      });
    }
    return;
  }

  if (!sqliteDb) {
    const { DatabaseSync } = require('node:sqlite');
    if (DB_FILE !== ':memory:') {
      fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    }
    sqliteDb = new DatabaseSync(DB_FILE);
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  }
}

async function query(sql, params = []) {
  await connect();

  if (USE_POSTGRES) {
    const result = await pgPool.query(sql, params);
    return { rows: result.rows, rowCount: result.rowCount };
  }

  const { sql: sqliteSql, params: sqliteParams } = toSqliteQuery(sql, params);
  const stmt = sqliteDb.prepare(sqliteSql);
  const trimmed = sqliteSql.trim().toUpperCase();
  const returnsRows =
    trimmed.startsWith('SELECT') ||
    trimmed.startsWith('PRAGMA') ||
    /\bRETURNING\b/i.test(sqliteSql);

  if (returnsRows) {
    const rows = stmt.all(...sqliteParams);
    return { rows, rowCount: rows.length };
  }

  const info = stmt.run(...sqliteParams);
  return {
    rows: [],
    rowCount: typeof info.changes === 'number' ? info.changes : 0,
    lastInsertRowid: info.lastInsertRowid
  };
}

async function initDb() {
  if (initialized) return;
  await connect();

  if (USE_POSTGRES) {
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'student',
        birthday TEXT,
        preferred_mode TEXT DEFAULT 'Both (Dual-Coding)',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS materials (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        reading_level TEXT NOT NULL,
        estimated_minutes INTEGER NOT NULL,
        is_simplified BOOLEAN NOT NULL DEFAULT FALSE,
        audio_available BOOLEAN NOT NULL DEFAULT FALSE,
        excerpt TEXT NOT NULL DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } else {
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'student',
        birthday TEXT,
        preferred_mode TEXT DEFAULT 'Both (Dual-Coding)',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS materials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        reading_level TEXT NOT NULL,
        estimated_minutes INTEGER NOT NULL,
        is_simplified INTEGER NOT NULL DEFAULT 0,
        audio_available INTEGER NOT NULL DEFAULT 0,
        excerpt TEXT NOT NULL DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  await seedInitialData();
  initialized = true;
}

async function seedInitialData() {
  let instructorId = null;

  for (const demo of DEMO_USERS) {
    const existing = await query('SELECT id FROM users WHERE email = $1', [demo.email]);
    if (existing.rows.length > 0) {
      if (demo.role === 'instructor') instructorId = existing.rows[0].id;
      continue;
    }

    const passwordHash = await bcrypt.hash(demo.password, 10);
    const createdAt = new Date().toISOString();
    const inserted = await query(
      `INSERT INTO users (full_name, email, password_hash, role, birthday, preferred_mode, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        demo.fullName,
        demo.email,
        passwordHash,
        demo.role,
        demo.birthday,
        demo.preferredMode,
        createdAt
      ]
    );
    if (demo.role === 'instructor' && inserted.rows[0]) {
      instructorId = inserted.rows[0].id;
    }
  }

  const countRes = await query('SELECT COUNT(*) AS total FROM materials');
  const totalMaterials = Number(countRes.rows[0]?.total || 0);

  if (totalMaterials === 0) {
    const createdAt = new Date().toISOString();
    for (const item of initialMaterials) {
      await query(
        `INSERT INTO materials
          (title, subject, reading_level, estimated_minutes, is_simplified, audio_available, excerpt, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          item.title,
          item.subject,
          item.readingLevel,
          item.estimatedMinutes,
          Boolean(item.isSimplified),
          Boolean(item.audioAvailable),
          item.excerpt || '',
          instructorId,
          createdAt
        ]
      );
    }
  }
}

function formatUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    birthday: row.birthday || null,
    preferredMode: row.preferred_mode || 'Both (Dual-Coding)',
    createdAt: row.created_at
  };
}

function formatMaterial(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    title: row.title,
    subject: row.subject,
    readingLevel: row.reading_level,
    estimatedMinutes: Number(row.estimated_minutes),
    isSimplified: Boolean(row.is_simplified),
    audioAvailable: Boolean(row.audio_available),
    excerpt: row.excerpt || '',
    createdBy: row.created_by !== null && row.created_by !== undefined ? Number(row.created_by) : null,
    createdByName: row.created_by_name || null,
    createdAt: row.created_at
  };
}

async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  initialized = false;
}

module.exports = {
  initDb,
  query,
  closeDb,
  getDbInfo,
  formatUser,
  formatMaterial
};
