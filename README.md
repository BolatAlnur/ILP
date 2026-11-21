# LexiLearn — Inclusive Learning Platform for Dyslexia (Lab 6: REST API + External API)

**Authors:**
- **Bolat Alnur** — Homepage Architecture, `Header.jsx`, `HeroSection.jsx`, & Dyslexia Visual Comfort Tools
- **Usser Aidana** — AI Text Simplification Engine, `FeatureCard.jsx`, & `AuthForm.jsx` (Registration/Login Validation)
- **Nurbol Halyk** — AI Audio Explanations, `StudyMaterialCard.jsx`, `StudyMaterialLibrary.jsx` (Express API CRUD), & `Footer.jsx`

---

## Lab 6 — REST API & External Public API (branch `lab6`)

### Part 1 — Own REST API (`server/server.js`)
New/extended endpoints on top of Lab 5 (validation + clear status codes: `200`, `201`, `400`, `404`, `502`, `504`):

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `PATCH` | `/api/materials/:id` | Partial update (e.g. toggle `audioAvailable`); `400` on invalid fields / empty body, `404` if not found |
| `GET` | `/api/words/suggestions` | Hard words (8+ letters) extracted from our study material titles |
| `GET` | `/api/words/:word` | Dictionary lookup through the external API (see Part 2) |

Also: invalid word -> `400`, unknown `/api/*` route -> JSON `404`, malformed JSON body -> `400`, `readingLevel` must be Beginner / Intermediate / Advanced.
The frontend calls: `GET /api/status`, `GET/POST/PUT/PATCH/DELETE /api/materials`, `GET /api/words/suggestions`, `GET /api/words/:word`.

### Part 2 — External public API
- **API:** Free Dictionary API — `https://api.dictionaryapi.dev/api/v2/entries/en/<word>` (no key required).
- **Why:** helps learners with dyslexia understand and hear hard words from their study materials.
- **Backend:** `server/dictionaryService.js` calls the API (6 s timeout, 10 min in-memory cache) and returns only `word`, `phonetic`, `audio`, up to 3 `meanings` (2 definitions + synonyms each) and `sourceUrl`.
- **Frontend:** `src/components/WordHelper.jsx` (tab **Word Helper**) shows loading, success and error states.

### Environment variables (`server/.env`, copy from `server/.env.example`)
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | Express port |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed frontend origins |
| `DICTIONARY_API_URL` | `https://api.dictionaryapi.dev/api/v2/entries/en` | External API base URL |
| `EXTERNAL_API_TIMEOUT_MS` | `6000` | Timeout for the external request |

No secrets are needed for this API; `.env` is git-ignored.

### Demo steps
1. `cd server && cp .env.example .env && npm install && npm start`
2. In another terminal: `npm install && npm run dev`, open `http://localhost:5173`.
3. Open **Word Helper**, click a suggested word (or type `respiration`) -> external API request.
4. Open **Study Library**, click **Audio on/off** on a card -> `PATCH` request.
5. Error state: stop the backend, or search `asdfgh` (404 from the external API).

Quick check: `curl http://localhost:3000/api/words/respiration`

---

## 1. How to Install & Run (Server + Client)

Make sure **Node.js** is installed. Run the **Backend Server** and **Frontend Client** in two separate terminals inside the project folder:

### A. Backend Server (Port `3000`)
```bash
cd server
npm install
npm start
```
The Express REST API will run at `http://localhost:3000`.

### B. Frontend Client (Port `5173`)
```bash
npm install
npm run dev
```
The Vite + React app will run at `http://localhost:5173`.

To create a production frontend bundle:
```bash
npm run build
```

---

## 2. Express REST API Endpoints (`server/server.js`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/status` | Returns `{ status: "ok" }` health check |
| `GET` | `/api/hello` | Returns `{ message: "Hello from LexiLearn API" }` |
| `GET` | `/api/materials` (alias `/api/items`) | Lists all study materials; supports `?search=...` query filtering |
| `GET` | `/api/materials/:id` | Finds a single material via `.find()`, or returns `404` JSON error |
| `POST` | `/api/materials` | Validates `title` & `subject` (`400` on invalid), assigns `id: Date.now()`, returns `201` |
| `PUT` | `/api/materials/:id` | Updates an existing material by `id`, returning `404` if not found |
| `DELETE` | `/api/materials/:id` | Deletes a material via `.filter()`, returning `404` if `id` does not exist |

---

## 3. Project Folder Structure (`ILP-0.05`)

```text
ILP-0.05/
├── index.html                        # Vite entry HTML mounting #root
├── package.json                      # React 18 + Vite scripts & dependencies
├── vite.config.js                    # Vite React plugin configuration
├── README.md                         # Server & Client setup guide + API reference
├── server/
│   ├── package.json                  # Express & CORS backend dependencies
│   ├── server.js                     # Express app, logging middleware & REST API routes
│   ├── data.js                       # Custom CommonJS module with initial study materials
│   └── validators.js                 # Custom CommonJS module for payload validation
├── public/
│   └── images/                       # 6 custom dyslexia-accessible SVG illustrations
└── src/
    ├── main.jsx                      # ReactDOM.createRoot entry point
    ├── App.jsx                       # Root state container, API status badge & views
    ├── index.css                     # Dyslexia-accessible stylesheet & @media (max-width: 860px)
    └── components/
        ├── Header.jsx                # Brand header, 7-tab nav & paper tint switcher
        ├── HeroSection.jsx           # Reusable hero banner accepting props
        ├── FeatureCard.jsx           # Reusable feature card accepting props
        ├── StudyMaterialCard.jsx     # Reusable CRUD item card accepting item, onEdit, onDelete
        ├── StudyMaterialLibrary.jsx  # React CRUD connected to Express API via fetch() + useEffect
        ├── AuthForm.jsx              # 7-field Registration & Login with live validation
        └── Footer.jsx                # Shared 3-column team attribution footer
```

---

## 3. Lab 4 Defense Cheat-Sheet (Components, Props, `useState`, Events)

### A. Modular Components & Props (`src/components/`)
1. **`Header.jsx`**
   - **Props received:** `activePage`, `onNavigate`, `paperTint`, `onTintChange`
   - **Purpose:** Renders the top Reading Comfort Bar (switching between Warm Cream, Soft Yellow, Sky Blue, and Gentle Sage paper tints) and the 7 navigation tabs.
2. **`HeroSection.jsx`**
   - **Props received:** `title`, `subtitle`, `badgeText`, `onNavigate`
   - **Purpose:** Displays the homepage hero banner and CTA buttons that trigger `onNavigate('library')` and `onNavigate('simplification')`.
3. **`FeatureCard.jsx`**
   - **Props received:** `title`, `description`, `badge`, `icon`, `ctaLabel`, `onAction`
   - **Purpose:** Reusable card used on the homepage to showcase AI Simplification, Audio Explanations, Visual Tools, and the Study Library.
4. **`StudyMaterialCard.jsx`**
   - **Props received:** `item`, `isEditing`, `onEdit`, `onDelete`, `onNavigate`
   - **Purpose:** Renders an individual study pack with conditional badges (`AI Simplified`, `Audio Narration`), an `.is-editing` highlight border when selected for editing, and **Edit** / **Delete** action buttons.
5. **`StudyMaterialLibrary.jsx`**
   - **Props received:** `onNavigate`
   - **Purpose:** Complete CRUD module (Create, Read, Update, Delete) + live keyword search + modality/level filters. Dynamically renders `<StudyMaterialCard key={item.id} ... />` using `.map()`.
6. **`AuthForm.jsx`**
   - **Props received:** `onNavigate`
   - **Purpose:** Controlled Registration Form (7 required fields) and Login Form with live field-level validation (`onChange`, `onBlur`, `onSubmit`).
7. **`Footer.jsx`**
   - **Props received:** `onNavigate`
   - **Purpose:** Credits **Bolat Alnur**, **Usser Aidana**, and **Nurbol Halyk** and provides quick navigation links.

---

### B. Where `useState` is Used
- **`src/App.jsx`**:
  - `activePage`: Tracks the active view (`'home'`, `'simplification'`, `'audio'`, `'visual'`, `'library'`, `'about'`, `'auth'`).
  - `paperTint`: Controls the dyslexia paper overlay class (`'cream'`, `'yellow'`, `'blue'`, `'green'`).
  - `selectedTier`: Switches between Original Academic, Tier 2 Guided Summary, and Tier 1 Plain Language in the AI Simplification view.
  - `activeHighlightIndex` & `playbackSpeed`: Controls the synchronized word-by-word read-aloud simulator.
- **`src/components/StudyMaterialLibrary.jsx`**:
  - `items`: Array of study material objects initialized from `localStorage` (`lexilearn_materials`) inside a `try/catch` block.
  - `searchQuery`, `categoryFilter`, `levelFilter`: Live search and filtering state.
  - `editingItem`: Holds the item currently being edited (`null` when creating a new item).
  - `formData` & `errors`: Controlled form inputs and inline validation messages.
- **`src/components/AuthForm.jsx`**:
  - `regData`, `regErrors`, `regTouched`: Tracks all 7 registration fields (`fullName`, `email`, `birthday`, `preferredMode`, `password`, `confirmPassword`, `consent`) and their live inline validation state.
  - `savedProfile`: Loaded/saved in `localStorage` (`lexilearn_user_profile`) using `try/catch` and `JSON.stringify`/`JSON.parse`. **Security rule:** Plain-text passwords are never stored in `localStorage`.
