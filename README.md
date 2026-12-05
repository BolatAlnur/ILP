# LexiLearn — Inclusive Learning Platform for Dyslexia (Endterm Project Stage II)

**Full-Stack Web Application:** React (Vite) + Node.js/Express + SQL Database (PostgreSQL / SQLite) + JWT Authentication & RBAC (`student` / `instructor`) + External Dictionary API + Backend AI Study Text Simplifier.

- **Repository Link:** `https://github.com/BolatAlnur/ILP` (branch `endterm`)
- **Live Application URL (Frontend):** `https://lexilearn-web.onrender.com`
- **Live Backend API URL (Render + PostgreSQL):** `https://lexilearn-api-h5vq.onrender.com/api/status`

---

## Team Members & Contributions (Equal Endterm Division)

| Member | Key Contributions |
| :--- | :--- |
| **Bolat Alnur** | **Frontend, Deployment & Documentation:** Dyslexia-friendly CSS system & visual comfort tools (`Header.jsx`, `HeroSection.jsx`, Visual Tools), centralized API client (`src/api.js`) & live status/session wiring (`App.jsx`), cloud deployment configuration (`render.yaml`, `vercel.json`) for Render Frontend + Backend + PostgreSQL, `.gitignore` secret hygiene, and `README.md`. |
| **Usser Aidana** | **JWT Authentication, Security (RBAC) & AI Feature:** Real SQL registration & login (`POST /api/auth/register`, `POST /api/auth/login`) with `bcryptjs` password hashing, JWT Bearer middleware (`server/authMiddleware.js`), 2-role access control (`student` vs `instructor` in `AuthForm.jsx` & protected routes), and backend AI Text Simplification engine (`server/aiService.js`, `POST /api/ai/simplify`, `AiSimplifier.jsx`). |
| **Nurbol Halyk** | **SQL Database CRUD, External API, Audio & Testing:** Relational SQL schema & dual PostgreSQL/SQLite layer (`server/db.js`), full Study Library CRUD (`StudyMaterialLibrary.jsx`, `StudyMaterialCard.jsx`, `/api/materials`), External Dictionary API (`server/dictionaryService.js`, `WordHelper.jsx`) & live Web Speech read-aloud (`AudioSupport.jsx`), and 12-case automated test suite (`server/tests/api.test.js`, `TESTING.md`). |

---

## 1. Installation & Run Commands

**Prerequisites:** Node.js `v22.5+` (uses built-in `node:sqlite` for zero-setup local SQL development and `pg` for cloud PostgreSQL).

### A. Backend Server (`http://localhost:3000`)
```bash
cd server
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
npm install
npm start
```
> Edit `server/.env` and set a strong `JWT_SECRET` before deploying. On first start, the server automatically creates the SQL tables (`users`, `materials`) and seeds the demo accounts and study packs.

### B. Frontend Client (`http://localhost:5173`)
Open a second terminal in the project root:
```bash
npm install
npm run dev
```

### C. Production Build
```bash
npm run build
```

### D. Automated Tests (Auth, RBAC, SQL CRUD, Validation & External API/AI Failures)
```bash
cd server
npm test
```

---

## 2. Test Credentials for Demonstration

These accounts are automatically seeded into the SQL `users` table with `bcryptjs` hashed passwords on first startup:

| Role | Email | Password | Permissions |
| :--- | :--- | :--- | :--- |
| **Instructor** | `instructor@lexilearn.edu` | `Instructor123!` | Full access: Create, Edit (`PUT`), Toggle (`PATCH`), **Delete** (`DELETE`) study materials, view own profile (`GET /api/auth/me`), and view the **Registered Learners Directory** (`GET /api/auth/users`). |
| **Student** | `student@lexilearn.edu` | `Student123!` | Standard access: Create, Edit (`PUT`), Toggle (`PATCH`) study materials, view own profile (`GET /api/auth/me`). Receives **`403 Forbidden`** on `DELETE /api/materials/:id` and `GET /api/auth/users`. |

You can also register a brand-new account (`student` or `instructor`) directly on the **Account / Sign In** tab.

---

## 3. Environment Variables

> **Security:** `.env` and `server/.env` are listed in `.gitignore` and are **never committed to Git**. Only `.env.example` templates are tracked.

### Backend (`server/.env`, template: `server/.env.example`)
| Variable | Default / Example | Required | Purpose |
| :--- | :--- | :-: | :--- |
| `PORT` | `3000` | No | Express API port |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | No | Comma-separated allowed frontend origins (`*` allowed for public demo) |
| `JWT_SECRET` | *(strong random string)* | **Yes** | Secret key used to sign and verify JWT Bearer tokens |
| `JWT_EXPIRES_IN` | `1h` | No | JWT expiration lifetime (`1h` default) |
| `DATABASE_URL` | `postgresql://user:pass@host:5432/lexilearn` | Cloud only | PostgreSQL connection string (when empty, automatically uses local SQLite) |
| `DB_FILE` | `./data/lexilearn.sqlite` | Local only | SQLite database file path (git-ignored) |
| `DICTIONARY_API_URL` | `https://api.dictionaryapi.dev/api/v2/entries/en` | No | External Free Dictionary API base URL |
| `EXTERNAL_API_TIMEOUT_MS` | `6000` | No | Timeout (ms) for external dictionary requests |
| `AI_PROVIDER` | `transformers` | No | `transformers` (local Transformers.js) or `huggingface` (hosted inference) |
| `AI_MODEL` | `Xenova/LaMini-Flan-T5-77M` | No | AI model identifier |
| `AI_TIMEOUT_MS` | `30000` | No | Timeout (ms) for hosted AI requests |
| `HF_API_TOKEN` | *(secret token)* | Only for `huggingface` | Hugging Face API token (kept strictly on backend) |

### Frontend (`.env`, template: `.env.example`)
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://localhost:3000/api` | Base URL of the deployed backend API (e.g. `https://lexilearn-api.onrender.com/api`) |

---

## 4. API Routes Reference

### Health & Authentication (SQL + `bcryptjs` + JWT)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/status` | Public | Health check + active SQL database engine (`sqlite` / `postgresql`) |
| `POST` | `/api/auth/register` | Public | Registers new user in SQL `users` table (bcrypt hash, `409` on duplicate email), returns JWT + user |
| `POST` | `/api/auth/login` | Public | Verifies email & bcrypt hash (`401` on wrong password), issues JWT `{ userId, role }` (`expiresIn: "1h"`) |
| `GET` | `/api/auth/me` | **JWT Required** (`student` / `instructor`) | Returns currently authenticated user profile from SQL DB |
| `GET` | `/api/auth/users` | **JWT + `instructor` Role** | Lists all registered users (without `password_hash`); returns `403` for students |

### Study Materials (SQL CRUD)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/materials` | Public | Lists study materials from SQL DB; supports `?search=...` filtering |
| `GET` | `/api/materials/:id` | Public | Fetches a single study material (`400` invalid ID, `404` not found) |
| `POST` | `/api/materials` | **JWT Required** | Validates payload (`400`), inserts into SQL `materials` with `created_by`, returns `201` |
| `PUT` | `/api/materials/:id` | **JWT Required** | Full update of an existing study material in SQL DB |
| `PATCH` | `/api/materials/:id` | **JWT Required** | Partial update (e.g. toggle `audioAvailable` or `isSimplified`) in SQL DB |
| `DELETE` | `/api/materials/:id` | **JWT + `instructor` Role** | Deletes a study material from SQL DB (`403` for students, `404` if not found) |

### External Public API & AI Feature
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/words/suggestions` | Public | Extracts hard words (8+ letters) from SQL study material titles |
| `GET` | `/api/words/:word` | Public | Calls external Free Dictionary API (6s timeout, 10m cache, trimmed JSON) |
| `GET` | `/api/ai/info` | Public | Safe metadata about the backend AI provider and model (never exposes tokens) |
| `POST` | `/api/ai/simplify` | Public | AI study text simplifier / summarizer / explainer (`simplify`, `summarize`, `explain`) |

---

## 5. Testing & Verification

Run the full automated suite with `cd server && npm test`.  
All **12 automated tests pass**, covering registration, valid login, wrong password (`401`), missing/invalid JWT (`401`), protected routes & 2-role RBAC (`403` vs `200`), complete SQL CRUD lifecycle, 4+ API validation/error cases (`400`/`404`), and external Dictionary API / AI service failure handling (`404`/`502`/`503`/`504`).

See **[TESTING.md](./TESTING.md)** for the full table of **Expected vs. Actual Results**.

---

## 6. Cloud Deployment (Frontend + Backend + SQL Database)

This repository includes `render.yaml` (Render Blueprint) and `vercel.json` for fast cloud deployment:

### Recommended: Deploy All 3 Parts Together on Render (Free Tier)
1. Push branch `endterm` (or merge into `main`) to GitHub: `https://github.com/BolatAlnur/ILP`.
2. Go to [render.com](https://render.com) -> **New** -> **Blueprint**.
3. Connect the `BolatAlnur/ILP` repository and select the `endterm` branch.
4. Render reads `render.yaml` and automatically provisions:
   - **PostgreSQL SQL Database** (`lexilearn-db`)
   - **Express Backend API** (`lexilearn-api`) with auto-generated `JWT_SECRET` and linked `DATABASE_URL`
   - **React Frontend Static Site** (`lexilearn-web`) automatically wired to `lexilearn-api` via `VITE_API_URL`
5. Wait ~2-3 minutes for the build to finish, open the `lexilearn-web` URL, and verify the green badge **`Backend API: Online (POSTGRESQL)`** in the top right!

### Alternative: Vercel (Frontend) + Render (Backend + PostgreSQL)
1. Deploy the `server/` directory on Render as a Web Service with a Render PostgreSQL (or Neon) `DATABASE_URL` and `JWT_SECRET`.
2. Import the repository root on [vercel.com](https://vercel.com) and set environment variable:
   - `VITE_API_URL=https://<your-render-backend>.onrender.com/api`
3. Deploy and paste the live Vercel URL at the top of this README.

---

## 7. Project Folder Structure

```text
ILP/
├── render.yaml                       # Render Blueprint (PostgreSQL + Backend + Frontend)
├── vercel.json                       # Vercel SPA rewrite configuration
├── .env.example                      # Frontend environment variable template
├── README.md                         # Setup, API routes, test credentials & deployment guide
├── TESTING.md                        # Documented test cases (Expected vs. Actual results)
├── server/
│   ├── .env.example                  # Backend env template (secrets never committed)
│   ├── package.json                  # Express, bcryptjs, jsonwebtoken, pg, transformers
│   ├── db.js                         # SQL layer (PostgreSQL + SQLite) + schema & demo seeds
│   ├── authMiddleware.js             # JWT signing, Bearer verification & requireRole RBAC
│   ├── server.js                     # Express REST API, Auth, SQL CRUD, External API & AI
│   ├── validators.js                 # Auth, ID, CRUD, dictionary & AI payload validation
│   ├── dictionaryService.js          # Free Dictionary API service + cache + timeout
│   ├── aiService.js                  # Transformers.js / Hugging Face AI simplification
│   └── tests/
│       └── api.test.js               # 12 automated Endterm Stage II tests
└── src/
    ├── api.js                        # Centralized fetch helper with automatic Bearer JWT
    ├── App.jsx                       # Root app, live API/DB status & JWT session restoration
    └── components/
        ├── Header.jsx                # Nav bar, reading comfort bar, active user & Sign Out
        ├── AuthForm.jsx              # Real SQL Register/Login, Demo buttons & RBAC panel
        ├── StudyMaterialLibrary.jsx  # SQL CRUD connected to JWT-protected endpoints
        ├── StudyMaterialCard.jsx     # Study pack card (AI Simplify, Toggle, Edit, Delete)
        ├── WordHelper.jsx            # External Free Dictionary API lookup
        └── AiSimplifier.jsx          # Backend AI text simplifier / summarizer / explainer
```
