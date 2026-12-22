# JanVaani — Complete Project Inspection & Audit (`PROJECT_AUDIT.md`)

**Initial Audit Date:** 2026-12-21  
**Post-Fix Re-Verification Date:** 2026-12-22  
**Workspace:** `c:\Users\tarun\My LookOut\JanVaani`

---

## 1. Directory & Asset Inventory

| Component | Path | Current State | Verification Summary |
|---|---|---|---|
| **Backend API & Workers** | `backend/` | **Verified & Hardened** | Express 4, Mongoose 8, Socket.IO 4.8, ioredis 5.4 (+ in-memory dev fallback), Zod, Multer 2 (`uploadReportEvidencePhotos` multi-photo + `mediaUrls`, `sort=latest\|relevant`, social metadata in `sanitize.js`); `3` files, `13/13` Vitest + Supertest tests passing against `MongoMemoryServer` (`19.72s`) |
| **Python CLIP ML Service** | `ml-service/` | **Verified with Live CLIP Weights** | FastAPI service reusing `civic_analyzer.py` (`openai/clip-vit-base-patch32`); CPU `torch-2.16.0+cpu` and `transformers-5.27.1` installed in `.venv` with local `.hf_cache`; `6/6` Pytest passing (`22.82s`, including real CLIP + duplicate logic) |
| **Admin & Authority Web** | `admin-web/` | **Verified & Built (OSM + MapLibre)** | React 18, Vite 6 (`optimizeDeps.exclude: ['maplibre-gl']`), Tailwind CSS 3.4, Framer Motion 11, React Router 7, Lucide Icons, Socket.IO client, `maplibre-gl` + OpenStreetMap raster tiles (`GeoHeatmapCanvas.jsx`, `public/maplibre-gl-worker.mjs`), Nginx SPA `nginx.conf`; `vite build` succeeds cleanly (`2048` modules, `15.27s`); browser QA passed with `0` console/HTTP errors |
| **Citizen Mobile App** | `mobile/` | **Verified on Web & Bundled for Android/iOS (Social Feed + OSM MapLibre)** | Expo SDK 52, React Native 0.76.6, Reanimated 3.16, React Query 5, `expo-camera`, `expo-location`, `expo-secure-store`, `maplibre-gl` + `react-native-webview` + `react-native-maps` `<UrlTile>` fallback (`NativeMapPanel.js` & `NativeMapPanel.native.js`, `babel.config.js` `transformImportMeta` + class static block support, `public/maplibre-gl-worker.mjs`), Instagram-inspired `IssueFeedCard`/`FullScreenMediaModal`/`HomeScreen`; `6/6` Jest tests passed (`27.979s`); Web (`3.43 MB`), Android (`4.17 MB` `.hbc`), and iOS (`4.15 MB` `.hbc`) bundles exported cleanly |
| **Load & Concurrency Suite** | `load-tests/` | **Executed Live** | Contains `k6/janvaani-load-test.js` (`k6` binary unavailable on host) and newly implemented `run-concurrent-benchmark.mjs` (`worker_threads` multi-VU engine) executed across 100/500/1000/Stress/Spike/Soak scenarios |
| **Infrastructure & Docs** | `docker-compose.yml`, `.env.example`, `docs/` | **Configuration Verified** | Multi-service Compose setup (MongoDB 7.0, Redis 7.4, FastAPI ML, Node API, Nginx Admin Web with `nginx.conf` SPA routing) + 8 architecture/security/API docs; Docker Desktop daemon stopped on host during audit |

---

## 2. Implementation Status Matrix

### Fully Implemented & End-to-End Verified
- **23 Mongoose Collections & Geospatial Indexing** (`backend/src/models/`): `2dsphere` spatial indexes on `Issues`, `Wards`, `Blocks`, `NagarPalikas`; compound unique Hype index; immutable status & escalation history collections.
- **Mobile-Number-First Citizen Auth & Session Security** (`authController.js`, `otpService.js`, `tokenService.js`): OTP signup, login, forgot-password OTP reset, bcrypt hashing, JWT access + rotating refresh tokens with reuse detection & family revocation.
- **Citizen Privacy & Identity Isolation** (`PrivateIdentity`, `sanitizeIssue`): Public feed and all authority roles receive `"JanVaani User"` only; only Super Admin reveal (`ACCESS_PRIVATE_IDENTITY`) decrypts/exposes `PrivateIdentity` with mandatory reason and immutable `AuditLog`.
- **3-Tier Authority Hierarchy & Jurisdiction RBAC** (`SUPER_ADMIN` -> `NAGAR_PALIKA_HEAD` -> `BLOCK_AUTHORITY` -> `WARD_AUTHORITY`): Backend-enforced jurisdiction filtering (`buildAuthorityScopeFilter`, `canAuthorityAccessIssue`) and subordinate creation hierarchy.
- **GeoJSON Polygon Issue Routing & Progressive Bounding-Box Discovery**: Issues auto-route into `Ward` / `Block` / `NagarPalika` / `Department`; `/issues/map` enforces bounded viewport queries (`$geoWithin`) and grid clustering at low zoom.
- **Server-Side Escalation & Verification Expiry Workers** (`escalationService.js`): Idempotent Day 3 -> Day 5 -> Day 7 -> Day 9 sweeps and 3-day citizen verification expiry (`PENDING_CITIZEN_VERIFICATION` -> expired state).
- **Live Camera Evidence & Verification Workflow**: Live capture timestamp, GPS distance vs submitted site, spoof/mock signals, resolution submission with proximity tolerance, citizen accept/reject (`REJECTED_REOPENED` notifies all 4 tiers), and Super Admin dispute resolution.
- **Real CLIP Inference & Persistent Duplicate Detection** (`ml-service/app/civic_analyzer.py`, `backend/src/services/mlClientService.js`): Persistent MongoDB nearby-issue embeddings passed to `/analyze-report` and `/verify-resolution`.
- **Critical Zone & Normalized Authority Performance Analytics** (`analyticsService.js`): Composite severity + recurrence + density scoring and SLA-normalized comparisons.

### Partially Implemented / External-Credential Dependent
- **WhatsApp Business Cloud API & Twilio / MSG91 SMS OTP** (`otpService.js`): Production HTTP clients implemented; uses `DEV_PREVIEW` when `WHATSAPP_ACCESS_TOKEN` / SMS credentials are unset.
- **Official Social Media Auto-Publishing** (`socialMediaService.js`): X, Facebook, Instagram, Threads API adapters implemented; falls back cleanly to `MANUAL_REQUIRED` draft workflow when tokens are absent (never fakes published state).
- **Google Play Integrity Server Attestation** (`integrityService.js`): Records client tokens and risk signals; server-side Google Play Integrity API decryption requires `GOOGLE_CLOUD_PROJECT_NUMBER` + Google service account credentials.
- **S3 Cloud Object Storage (`STORAGE_DRIVER=s3`)** (`storageService.js`): Local storage driver verified live; switching to `s3` requires wiring `@aws-sdk/client-s3` and S3 bucket credentials.

---

## 3. Summary of Defects Discovered & Fixed Across Phases 1–14

1. **P0 — CORS Allowlist Bypass** (`backend/src/app.js`): Fixed unconditional `callback(null, true)` so non-allowlisted `Origin` headers are rejected cleanly.
2. **P0 — Unescaped `$regex` Injection / ReDoS** (`issueController.js`, `authorityController.js`, `geo.js`): Added `escapeRegex()` on all user search inputs.
3. **P0 — Production Default Secrets Allowed** (`backend/src/config/env.js`, `server.js`): Added `validateProductionConfig()` rejecting dev fallback secrets when `NODE_ENV=production`.
4. **P1 — Concurrent Hype & Resolution Verification Race Conditions** (`issueController.js`): Made `addHype` catch duplicate `11000` idempotently; made `VerificationRecord` & `Issue` updates atomic (`findOneAndUpdate` status locks).
5. **P1 — Malformed JSON Returning HTTP 500** (`errorHandler.js`): Normalized `entity.parse.failed` / `err.status === 400` to `400 INVALID_JSON`.
6. **P1 — Unbounded Map Bounding Box** (`issueController.js`): Enforced `minLng < maxLng`, `minLat < maxLat`, max span `180° x 90°`.
7. **P1 — `WARD_AUTHORITY` Scoping Leak on `listWards`** (`adminController.js`): Restricted ward list query to `authorityProfile.wardId` for Ward Authorities.
8. **P1 — Signup Atomicity & Actual OTP Channel Recording** (`authController.js`, `otpService.js`): Added compensating rollback on partial failure and recorded real OTP delivery channel (`WHATSAPP` / `SMS` / `DEV_PREVIEW`).
9. **P1 — Missing Admin Dispute Resolution Action & Routes** (`adminController.js`, `adminRoutes.js`, `DisputesPage`): Added `POST /api/v1/admin/disputes/:id/resolve`.
10. **P1 — Mobile Multipart FormData Upload Failures on RN / Expo Web** (`mobile/src/utils/formDataUpload.js`, `ReportIssueScreen.js`, `AIReviewScreen.js`, `ResolutionRejectionScreen.js`).
11. **P1 — Mobile Stale Session After Refresh Failure & Silent Web Alerts** (`api/client.js`, `AuthContext.js`, `utils/alerts.js`, auth/profile/issue screens): Added `subscribeAuthExpired` auto-logout, inline error banners, and `showAlert`.
12. **P2 — Mobile Crashes/Hangs, Empty Map/Feed Dead-Ends & Missing Categories** (`ExploreMapScreen.js`, `HomeScreen.js`, `IssueDetailsScreen.js`, `MyIssuesScreen.js`, `NotificationsScreen.js`, `IssueCommentsScreen.js`, `ReportIssueScreen.js`, `LiveCameraModal.js`): Added `NativeMapPanel` platform split (fixing Metro Web `codegenNativeCommands` bundler crash), error/retry views, all 10 categories, status/severity filter modal, Pune active zone fallback, `KeyboardAvoidingView`, and responsive modal sizing.
13. **P2 — ML Duplicate False Positives Across Categories & Resolved Issues** (`ml-service/app/civic_analyzer.py`): Integrated visual embedding similarity + category compatibility + non-`SOLVED` status filtering.
14. **P2 — Backend Single-Process CPU/Latency Bottleneck** (`auth.js`, `tokenService.js`, `server.js`): Added Redis 15s auth lookup cache with explicit revocation invalidation + TCP `backlog: 2048` + `keepAliveTimeout: 65000`, cutting 100-VU avg latency by `2.71x` (`194.66 ms -> 71.89 ms`).
15. **P1 — Admin Web Direct SPA Route 404 & MapLibre Vite Worker Error** (`admin-web/nginx.conf`, `admin-web/Dockerfile`, `admin-web/vite.config.js`, `GeoHeatmapCanvas.jsx`): Added Nginx `try_files` SPA fallback, excluded `maplibre-gl` from Vite `optimizeDeps`, added `public/maplibre-gl-worker.mjs`, wired `setWorkerUrl`, auto-`fitBounds`, and marker preview strip.
16. **P1 — Mobile Metro Web MapLibre Bundler Crash & Canvas Sizing** (`mobile/babel.config.js`, `NativeMapPanel.js`, `NativeMapPanel.native.js`, `ExploreMapScreen.js`): Added `transformImportMeta` + `@babel/plugin-transform-class-static-block` in Babel, split Web (`maplibre-gl` + OSM raster tiles + `ResizeObserver`) vs Native (`react-native-webview` MapLibre + `react-native-maps` `<UrlTile>` fallback), added `public/maplibre-gl-worker.mjs`, and raised `locateBtn` (`bottom: 40`) clear of MapLibre attribution.
17. **P2 — Social-Media Civic Feed & Cross-Screen Map Navigation** (`backend/src/utils/sanitize.js`, `issueController.js`, `storageService.js`, `issueRoutes.js`, `mobile/src/components/IssueFeedCard.js`, `FullScreenMediaModal.js`, `HomeScreen.js`, `IssueDetailsScreen.js`, `IssueCommentsScreen.js`, `IssueShareScreen.js`, `ProfileScreen.js`): Implemented multi-photo evidence `mediaUrls`, `sort=latest|relevant`, anonymous social metadata, Instagram-inspired infinite social feed cards with carousel/lightbox/expandable descriptions, optimistic Hype, native share fallback, Feed<->Map focus round-trip, and live `ProfileScreen` civic impact stats.
