# JanVaani — Comprehensive Test & Verification Results (`TEST_RESULTS.md`)

**Final Verification Date:** 2026-12-22  
**All automated test suites & production builds below were executed AFTER the final code edits.**

---

## 1. Automated Test Suite Summary

| Suite / Command | Framework | Result | Coverage Highlights |
|---|---|---|---|
| **Backend Integration & Security** (`cd backend; npm test`) | Vitest 2.1.9 + Supertest + `MongoMemoryServer` | **3 files, 13/13 passed** (`19.72s`) | OTP signup/login/forgot-password, refresh token reuse revocation, live-camera geo/mock check, PII masking & audited reveal, 3-tier jurisdiction isolation, resolution/rejection/re-resolution flow, Day 3–9 escalation & 3-day expiry sweep, multi-photo `mediaUrls`, social feed `latest`/`relevant` sorting & pagination, anonymized share metadata, CORS, ReDoS regex escape, malformed JSON (`400 INVALID_JSON`), NoSQL `$ne` rejection, invalid map bbox, spoofed/9MB uploads, 8-way concurrent Hype & 5-way concurrent Verification atomic locks, production secret checks. |
| **Python CLIP ML Service** (`cd ml-service; .\.venv\Scripts\python.exe -m pytest -v`) | Pytest 9.2.0 + FastAPI `TestClient` + `openai/clip-vit-base-patch32` | **6/6 passed** (`22.82s`) | Auth key check (`401`), `/health` & model info, Haversine accuracy, `/analyze-report`, `/classify-image`, `/detect-duplicate`, `/verify-resolution`, and real CLIP weights (`test_real_clip.py`: same-image dup `>=0.99`, same-location different-category non-dup `False`, >300m non-dup `False`, shifted image dup `True`, before/after change detection). |
| **Citizen Mobile UI & Social Feed Regression** (`cd mobile; npm test -- --forceExit`) | Jest 29.7 + `jest-expo` + React Native Testing Library | **1 suite, 6/6 passed** (`27.979s`) | `SplashScreen -> Welcome` flow, `LoginScreen` -> `ForgotPassword`, Instagram-inspired `HomeScreen` social feed & Hype toggle (`react-native-webview` & `expo-clipboard` mocks), `ReportIssueScreen` (all 10 civic categories verified), `IssueDetailsScreen` error recovery with visible `Retry` button, `ExploreMapScreen` severity/status filter modal + `MyIssuesScreen` tab switching + `ProfileScreen` stats (zero console/React `act(...)` warnings). |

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
