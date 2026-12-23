# JanVaani — Comprehensive Test & Verification Results (`TEST_RESULTS.md`)

**Final Verification Date:** 2026-12-23  
**All automated test suites, production builds, and Docker container builds below were executed AFTER the final source edits.**

---

## 1. Automated Test Suite Summary (2026-12-23 Latest Run)

| Suite / Command | Framework | Result | Coverage Highlights |
|---|---|---|---|
| **Backend Integration, Security & Critical Workflows** (`cd backend; npm test`) | Vitest 2.1.9 + Supertest + `MongoMemoryServer` | **5 files, 21/21 passed** (`11.45s`) | Covers `push-notifications.test.js` (`4`), `auth-and-precheck.test.js` (`2`), `security-and-edge-cases.test.js` (`4`), `janvaani.test.js` (`7`), and `critical-requirements.test.js` (`4`): Zone+Department routing isolation (Ward 1 Roads vs Ward 2 Sanitation), overlapping polygon disambiguation, missing/unassigned GPS Admin Review Queue, configurable Department escalation hierarchies & single SLA reminders without duplicates or verifying-state escalation, CLIP irrelevant/screenshot flagging without auto-striking, cross-account perceptual dHash reuse, Moderator dismiss vs 3-strike policy (Warn -> Strike 2 Cooldown -> Strike 3 Auto-Suspend), and Citizen Appeal reinstatement. |
| **Python CLIP ML Service** (`cd ml-service; .\.venv\Scripts\python.exe -m pytest -v`) | Pytest 9.2.0 + FastAPI `TestClient` + `openai/clip-vit-base-patch32` | **7/7 passed** (`11.72s`) | Auth key check (`401`), `/health` & model info, Haversine precision, `/analyze-report`, `/classify-image`, `/detect-duplicate`, `/verify-resolution`, perceptual 64-bit dHash & quality/EXIF helpers (`test_perceptual_dhash_and_quality_metadata`), and real CLIP weights (`test_real_clip.py`). |
| **Mobile Citizen, Authority & Super Admin Regression** (`cd mobile; npm test -- --forceExit`) | Jest 29.7 + `jest-expo` + React Native Testing Library | **3 suites, 14/14 passed** (`5.688s`) | `pushNotifications.test.js` (role isolation for `SUPER_ADMIN`/`AUTHORITY` + citizen Expo token registration & error handling), `screens.test.js` (Social Feed `HomeScreen`, Hype, Map, All 10 categories, error retries), and `roleAndModeration.test.js` (`AccountSecurityScreen` suspended citizen strikes + appeals submission, `AuthorityQueueScreen` SLA overdue + status action, `AdminModerationScreen` Super Admin dismiss/strike review, and `ReportIssueScreen` Live Camera + Gallery option). |

---

## 2. Live Docker Stack & Bundle Verification (2026-12-23)

- **Rebuilt Live Containers (`docker compose up -d --build backend ml-service admin-web`):** All `5` Compose services running (`janvaani-admin-web` `:5173`, `janvaani-backend` `:5000`, `janvaani-ml` `:8000`, `janvaani-mongo:healthy` `:27019`, `janvaani-redis:healthy` `:6381`).
- **Live HTTP Checks:**
  - `GET http://127.0.0.1:5000/health` -> `200` (`{"success":true,"service":"janvaani-backend","environment":"development",...}`).
  - `GET http://127.0.0.1:5000/api/v1/moderation/cases` (unauthenticated) -> `401` (Moderation router mounted & JWT-protected).
  - `GET http://127.0.0.1:8000/health` (without key) -> `401 {"detail":"Unauthorized ML service request"}`.
  - `GET http://127.0.0.1:5173` -> `200 OK`.
- **Admin Web Production Build (`cd admin-web; npm run build`):** `vite v6.4.6` transformed `2,049` modules in `6.39s` (`dist/index.html 0.77 kB`, `dist/assets/index-yAKfYnun.css 91.49 kB`, `dist/assets/index-BEgyltK0.js 1,529.83 kB`).
- **Mobile Expo Android Bundle Export (`npx expo export --platform android --output-dir .expo-verify`):** `Android Bundled 21256ms index.js (1417 modules)`, `_expo/static/js/android/index-d6ba2ae468a9daabd14093601b7f2534.hbc (4.42 MB)`, `36` assets (temporary `.expo-verify` deleted post-check).

*(Historical 2026-12-22 Full-Stack Script & Browser QA Baseline preserved below for reference)*

---

## 2. Live Full-Stack Integration Verification (`:5000` API <-> `:8000` Real CLIP ML & `:5055` Social API)

Executed `verify_live_backend_ml.py` against live running daemons (`devServer.js` + Uvicorn FastAPI CLIP):
1. `POST /api/v1/auth/login` authenticated Citizen (`+919876543210`) and Ward 1 Authority (`+919000000030`) (`200 OK`).
2. `POST /api/v1/issues/precheck` with textured pothole JPEG hit live `:8000 /analyze-report` (`openai/clip-vit-base-patch32`): classified as `ROAD_POTHOLE` (`confidence: 0.6`, `available: true`, `POLYGON_INTERSECT`).
3. `POST /api/v1/issues` created persisted issue `JV-9553-DEBC` routed to `Ward 1 — North Campus & Library Gate` with public reporter masked as `"JanVaani User"`.
4. Subsequent precheck `4.9m` away detected duplicate via persisted 512-d CLIP embeddings (`isDuplicate: true`, `similarityScore: 1`).
5. `PATCH /api/v1/issues/:id/status` moved ticket to `IN_PROGRESS`.
6. `POST /api/v1/issues/:id/resolution` with repaired asphalt JPEG hit live `:8000 /verify-resolution` (`rawResult.model_name === "openai/clip-vit-base-patch32"`, `resolutionConfidence: 0.937`, `visualChangeScore: 0.255`), transitioning issue to `PENDING_CITIZEN_VERIFICATION`.
7. `POST /api/v1/issues/:id/verify` (`decision: "ACCEPT"`) closed issue cleanly to `SOLVED`.

Executed `seed_and_verify_social_api.py` against live `:5055`:
1. Verified `11` total issues seeded (`7` real JPEGs including multi-photo carousel `mediaUrls`).
2. Verified feed pagination: Page 1 = `8`, Page 2 = `3`.
3. Verified Hype deduplication: repeated/duplicate Hype stayed `1` (`dupHypePreventedCount: 1`).
4. Verified cross-user comment visibility & privacy: comment posted by second citizen (`Vikram`) returned to `Maya` showing `"JanVaani User"` without exposing PII.

---

## 3. Live Browser End-to-End & Responsive UI Verification

| App | Viewport / Flows Tested | Results |
|---|---|---|
| **Admin & Authority Web** (`http://127.0.0.1:5174` & earlier `:5173`) | Full Super Admin & Ward 1 verification across 15 sidebar routes, audited `Maya Rao` PII reveal + `ACCESS_PRIVATE_IDENTITY` audit log, `DisputesPage`, `SettingsPage`, `390x844` mobile header layout (`374.67px <= 390px`), plus **OpenStreetMap + MapLibre GL JS** (`GeoHeatmapCanvas.jsx`) verification on Overview (`551.33 x 360` canvas) and Map Analytics (`567.33 x 360` canvas). | **Passed (`4aaab222-...` on `:5174`):** `0` console errors, `0` failed HTTP requests (`>= 400`), `/maplibre-gl-worker.mjs` loaded (`304`), all `4` `.maplibregl-marker` pins rendered inside canvas and clicking pins (`JV-2081`, `JV-2019`, `JV-1988`, `JV-2048`) opened bottom preview strip cleanly. |
| **Citizen Mobile Web — Social Feed & MapLibre** (`http://localhost:19006` at **`390x844`**) | Verified post-fix across 8 end-to-end steps: Login -> `Latest` social feed cards with real photos, `Read more` / `Show less`, and full-screen lightbox (`1 / 2`) -> `Waste` category filter (`2` posts) & Page-2 pagination (`11` posts) -> Optimistic Hype (`1 -> 2`) persisting across `page.reload()` -> Cross-user comment visibility & new comment (`Comment` count `1 -> 2`) -> Three-dot options & anonymized link copy (`http://127.0.0.1:5055/issues/...`, zero PII) -> `IssueDetails -> View on map` navigating to **MapLibre GL + OSM** (`osm-maplibre-panel` `352.67 x 497.67`, `.maplibregl-canvas` `353.33 x 498`) with highlighted marker preview -> `Open post →` round-trip -> `Profile` (`Maya Rao`, `+919876543210`, `VERIFIED`, `4 Reports`, `0 Solved`, `1 Hypes given`), plus earlier Logout/Signup/ForgotPassword/Report/LiveCamera flows. | **Passed (`b15c0ddc-...` on `:19006`):** All flows succeeded with `0` console errors, `0` HTTP `>= 400`, `GET /maplibre-gl-worker.mjs -> 200`, `hasLoadingText: false` on `Home`, unobstructed attribution control, and `0` visual broken images. |

---

## 4. Production Build & Native Environment Validation

- **Admin Web Production Build (`cd admin-web; npm run build`):** `vite build` transformed `2,048` modules cleanly in `15.27s` (`dist/index.html 0.77 kB`, `dist/assets/index-B2rLXDvA.css 90.32 kB`, `dist/assets/index-CPLPusoB.js 1,505.31 kB`), and `dist/maplibre-gl-worker.mjs` verified present (`True`).
- **Mobile Production Bundles (`npx expo export --platform web --platform android --platform ios --output-dir ".expo-verify-dist"`):**
  - Web bundle exported (`1,043` modules -> `3.43 MB` JS).
  - Android Hermes bytecode bundle exported (`1,279` modules -> `4.17 MB` `.hbc`).
  - iOS Hermes bytecode bundle exported (`1,279` modules -> `4.15 MB` `.hbc`).
  - Plus `73` static/vector/navigation assets and `.expo-verify-dist/maplibre-gl-worker.mjs` (`True`). Temporary `.expo-verify-dist` and uploaded test media under `backend/uploads/*` were cleaned after verification.
- **Backend Production Secret Validation (`validateProductionConfig()`):** Under `NODE_ENV=production` with default `.env` placeholders, startup rejects cleanly (`Security configuration error: JWT_ACCESS_SECRET must be explicitly configured...`).
- **Native Android Execution Scope:** `Medium_Phone_API_37.0` booted earlier to Android `17` (`x86_64`, `sys.boot_completed = 1`) with `adb reverse tcp:5000 tcp:5000`, while Expo Go / signed `com.janvaani.app` APK are absent on that AVD (and Docker Desktop daemon is stopped). Consequently, native Android runtime UI behavior for native `Share.share` sheets and `NativeMapPanel.native.js` (`react-native-webview`) is verified only through Jest mocks, Mobile Chrome Web (`390x844`), and `.hbc` compilation — **not** executed on an Android emulator/device or Docker container on this host.
