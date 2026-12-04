# LexiLearn Endterm Stage II — Testing Documentation

Automated test suite: `server/tests/api.test.js`  
Command to run:
```bash
cd server
npm test
```

Latest run summary (`node --test tests/api.test.js`):
- **Total tests:** 12
- **Passed:** 12
- **Failed:** 0
- **Duration:** ~1.7s (using isolated in-memory SQLite database `:memory:`)

---

## Documented Test Cases (Expected vs. Actual Results)

| # | Category | Test Case | Endpoint / Module | Expected Result | Actual Result | Status |
| :- | :--- | :--- | :--- | :--- | :--- | :-: |
| 1 | Auth — Registration | Register new student user + duplicate email check | `POST /api/auth/register` | `201 Created`, JWT issued, user saved in SQL `users` table with `$2a$10$`/`$2b$10$` bcrypt hash (never plaintext, never exposed in JSON); second identical email returns `409 Conflict` | Returned `201`, verified bcrypt hash regex `/^\$2[ab]\$10\$/` in SQL, `password_hash` omitted from JSON; duplicate returned `409` | PASS |
| 2 | Auth — Valid Login | Sign in seeded `student` and `instructor` accounts | `POST /api/auth/login` | `200 OK`, signed JWT issued containing `{ userId, role }` verified with `JWT_SECRET` | Returned `200`, valid JWT decoded with matching `userId` and `role` for both accounts | PASS |
| 3 | Auth — Wrong Password | Sign in with valid email and wrong password | `POST /api/auth/login` | `401 Unauthorized` with `"Invalid email or password."` | Returned `401` with `"Invalid email or password."` | PASS |
| 4 | Auth — Missing / Invalid Token | Call protected routes with no `Authorization` header and with tampered JWT | `GET /api/auth/me`, `POST /api/materials` | `401 Unauthorized` for missing token and `401 Unauthorized` for invalid signature | All 3 requests rejected with `401 Unauthorized` | PASS |
| 5 | Auth — Protected Action & 2 Roles | Student accesses `/api/auth/me` (`200`) and `/api/auth/users` (`403`); Instructor accesses `/api/auth/users` (`200`) | `GET /api/auth/me`, `GET /api/auth/users` | Student gets `200` on `/me` and `403 Forbidden` on `/users`; Instructor gets `200` and user list | Exact status codes (`200`, `403`, `200`) and user list returned | PASS |
| 6 | Database CRUD Flow | Full SQL lifecycle: Create -> Read -> Update (`PUT`) -> Partial Update (`PATCH`) -> Student Delete (`403`) -> Instructor Delete (`200`) -> Read after Delete (`404`) | `POST/GET/PUT/PATCH/DELETE /api/materials` | `201` -> `200` -> `200` -> `200` -> `403` (student) -> `200` (instructor) -> `404` | All 7 sequential SQL operations matched expected status codes and persisted data changes | PASS |
| 7 | Validation Error #1 | Create material with 2-char title, empty subject, invalid `readingLevel: "Expert"`, `estimatedMinutes: 500` | `POST /api/materials` | `400 Bad Request` with `details` array listing all validation errors | Returned `400` with `details` array containing >= 3 clear messages | PASS |
| 8 | Validation Error #2 | Invalid word parameter (`12345`) and non-numeric material ID (`not-a-number`) | `GET /api/words/12345`, `GET /api/materials/not-a-number` | `400 Bad Request` for both | Returned `400` with English-letter error for dictionary and numeric ID error for material | PASS |
| 9 | Validation Error #3 | AI simplify text shorter than 20 chars + malformed JSON request body | `POST /api/ai/simplify`, `POST /api/auth/login` | `400 Bad Request` with clear JSON error (no HTML stack trace) | Both returned clean JSON `400` (`at least 20 characters`, `invalid JSON`) | PASS |
| 10 | Error Case #4 | Request non-existent material (`999999`) and unknown API route (`/api/does-not-exist`) | `GET /api/materials/999999`, `GET /api/does-not-exist` | `404 Not Found` JSON error | Both returned `404` JSON responses | PASS |
| 11 | External API Failure | Dictionary service upstream network error (`ECONNREFUSED`), timeout (`AbortError`), and word not found (`404`) | `dictionaryService.lookupWord` | Throws `ExternalApiError` with status `502`, `504`, and `404` respectively | Threw `ExternalApiError` with exact statuses `502`, `504`, `404` | PASS |
| 12 | AI Service Failure | Call `simplifyStudyText` with `AI_PROVIDER=huggingface` and empty `HF_API_TOKEN` | `aiService.simplifyStudyText` | Throws `AiServiceError` with status `503 Service Unavailable` | Threw `AiServiceError` with status `503` | PASS |
