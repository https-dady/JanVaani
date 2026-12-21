# JanVaani — Feature Completion & Verification Report

## 1. Fully Implemented Features
- **Core Architecture & 21+ MongoDB Collections** (`backend/src/models/`): `users`, `private_identities`, `citizen_profiles`, `authority_profiles`, `nagar_palikas`, `blocks`, `wards`, `departments`, `jurisdictions`, `issues`, `issue_media`, `hypes`, `comments`, `notifications`, `resolution_submissions`, `verification_records`, `issue_status_history`, `escalation_history`, `audit_logs`, `social_media_integrations`, `device_integrity_records`, `sessions`, `platform_settings`.
- **Mobile-Number-First Citizen Authentication & Security** (`backend/src/controllers/authController.js`, `otpService.js`, `tokenService.js`):
  - Citizen mobile signup with full name, mobile number, password/confirm password, OTP expiry (`300s`), max attempts (`5`), resend cooldown (`60s`), rate limiting.
  - Login via mobile number + password with failed-attempt lockout.
  - Forgot password OTP reset invalidating all active user sessions (`tokenVersion` increment + refresh family revocation).
  - Rotating refresh tokens with reuse detection (`sessions` family revocation).
- **Citizen Privacy & Anonymity Isolation** (`backend/src/utils/sanitize.js`, `adminController.js`):
  - Public feeds, map markers, issue details, comments, authority consoles, and Day-9 awareness drafts expose `reporter: { displayName: "JanVaani User", isAnonymous: true }`.
  - Only `SUPER_ADMIN` can invoke `/api/v1/admin/citizens/:id/identity`, requiring an official `reason` and logging `ACCESS_PRIVATE_IDENTITY` in `audit_logs`.
- **Three User Levels & 3-Tier Authority Hierarchy** (`backend/src/middleware/auth.js`, `authorityController.js`):
  - `SUPER_ADMIN` -> `NAGAR_PALIKA_HEAD` -> `BLOCK_AUTHORITY` -> `WARD_AUTHORITY` + `CITIZEN`.
  - Backend-enforced jurisdiction isolation across all issue queries, status transitions, and subordinate creation endpoints.
- **Geospatial Routing & Progressive Map Discovery** (`backend/src/services/routingService.js`, `issueController.js`):
  - `$geoIntersects` Ward polygon matching with nearest-centroid fallback.
  - Progressive bounding-box endpoint (`/api/v1/issues/map`) with zoom-adaptive marker clustering and severity color coding (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`).
- **Live Camera, GPS & Device Integrity Verification** (`mobile/src/components/LiveCameraModal.js`, `mobile/src/utils/deviceIntegrity.js`, `backend/src/services/integrityService.js`):
  - Live `expo-camera` capture only (no default gallery upload) paired with synchronized GPS coordinates, timestamp, accuracy, mock-location flag, emulator detection, and configurable enforcement policy (`FLAG_FOR_REVIEW` / `REJECT` / `ALLOW_WITH_WARNING`).
- **Community Social Feed** (`issueController.js`):
  - Trending/Recent/Nearby sorting, unique 1-per-citizen Hype toggling, threaded comments & replies with edit/delete ownership checks, and canonical share tracking.
- **Automatic Escalation & 3-Day Citizen Verification** (`backend/src/services/escalationService.js`, `issueController.js`):
  - Server-side UTC sweep advancing unaddressed reports at **Day 3** (Block), **Day 5** (NP Head), **Day 7** (NP + Super Admin Monitor), and **Day 9** (Super Admin + official X/Instagram/Facebook/Threads post generation).
  - Authority live-camera resolution within site tolerance triggers a 3-day citizen verification window (`PENDING_CITIZEN_VERIFICATION`).
  - Citizen Accept -> `SOLVED`; Citizen Reject (with mandatory fresh live photo) -> `REJECTED_REOPENED` + immediate alerts to all 4 tiers; 3-day Timeout -> `VERIFICATION_EXPIRED` (never auto-closed).
- **Analytics & Critical Zone Detection** (`backend/src/services/analyticsService.js`):
  - Normalized Critical Zone scoring incorporating ward population, area (`sq km`), severity weights, unresolved ratio, and recurrence alongside spatial heatmap cells.
  - Normalized Authority Performance metrics (`resolutionRatePercent`, `citizenConfirmationRatePercent`, `slaComplianceRatePercent`, `reopenRatePercent`, `avgResolutionHours`).
- **Citizen Mobile Application (`mobile/`)**: All 20+ screens matching the JanVaani design palette (`#000000`, `#141E2B`, `#FD8549`, `#FFC123`, `#F1F3F5`, `#0E7A5F`, `#E5F5ED`).
- **Admin & Authority Web Dashboard (`admin-web/`)**: Responsive React + Vite + Tailwind + Framer Motion application covering all 18 Super Admin sections and jurisdiction-scoped Authority views.
- **Python CLIP FastAPI ML Service (`ml-service/`)**: Reuses `civic_analyzer.py` (`openai/clip-vit-base-patch32`, `haversine_m`, `CONF_THRESHOLD=0.55`, `RADIUS_M=50.0`, `SIM_THRESHOLD=0.85`), replaces in-memory ticket list with persistent candidate lookup, adds `/analyze-report`, `/classify-image`, `/detect-duplicate`, `/verify-resolution`, `/model-info`, `/health`, and `X-ML-Service-Key` auth.

## 2. Features Requiring External Credentials
- **WhatsApp Business Cloud API OTP**: Requires `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and approved template (`WHATSAPP_OTP_TEMPLATE_NAME`).
- **SMS Fallback OTP**: Requires Twilio (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) or MSG91 (`MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`). In non-production dev/test mode without credentials, OTP returns `channel: "DEV_PREVIEW"`; in `NODE_ENV=production`, delivery fails loudly until configured.
- **Official Social Media Auto-Publishing**: X (`X_ACCESS_TOKEN`), Facebook/Instagram/Threads (`META_GRAPH_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID`, `INSTAGRAM_BUSINESS_ID`, `THREADS_USER_ID`). Without credentials, posts stay in `PENDING_APPROVAL` / `MANUAL_REQUIRED` with explicit manual URL confirmation workflow—never falsely marked published.
- **Google Play Integrity Server Attestation**: Requires `GOOGLE_CLOUD_PROJECT_NUMBER` & Google Cloud service credentials for hardware verdict decryption.
- **Expo / FCM Push & S3 Cloud Storage**: Requires `EXPO_PUSH_ACCESS_TOKEN` / `FCM_SERVER_KEY` and `S3_*` credentials (`STORAGE_DRIVER=s3`) for cloud deployment.

## 3. ML Capabilities & Limitations
- Uses zero-shot `openai/clip-vit-base-patch32` text-image prompts (`civic_analyzer.py`).
- Baseline classes (`pothole`, `garbage`, `other`) come from the supplied `civic_analyzer.py`; expanded classes (`drainage_damage`, `waterlogging`, `streetlight_damage`) and `verify-resolution` clean/damaged prompts rely on zero-shot CLIP similarity without fine-tuning on labeled municipal imagery. Low-confidence predictions (`< 0.55`) automatically flag `needs_review: true`.

## 4. Features Awaiting Deployment Configuration & Load Testing
- **500–1,000 Concurrent User Load Test**: `load-tests/k6/janvaani-load-test.js` is delivered and ready, but `k6` and Docker/MongoDB/Redis server processes are not running in this Windows workstation sandbox, so live concurrency benchmarking against a provisioned multi-node deployment remains pending.
- **Native Android/iOS Device Build**: `expo-camera` and `react-native-maps` native permissions are configured in `mobile/app.json`; physical APK/IPA compilation requires EAS Build or Android Studio / Xcode SDKs.

## 5. Verification Results Observed in This Environment
- **Backend Vitest Integration Suite** (`backend/tests/janvaani.test.js`, `backend/tests/auth-and-precheck.test.js` against real `mongodb-memory-server` & Express/Supertest): **2 test files, 8 tests passed (0 failed)**.
- **Python FastAPI ML Service** (`ml-service/tests/test_ml_service.py` via `pytest` with monkeypatched deterministic CLIP outputs for offline test execution): **5 tests passed (0 failed)**. Note: Live `openai/clip-vit-base-patch32` weight download requires PyTorch/Transformers + Hugging Face network access in Docker/staging.
- **Admin Web Production Build** (`admin-web` `vite build`): **Succeeded cleanly (2046 modules transformed, bundle generated)**.
- **React Native Mobile Metro / Hermes Bundle** (`mobile` `npx expo export --platform android`): **Succeeded cleanly (1268 modules bundled into Hermes `.hbc`, 0 errors)**; iOS shares the same JS codebase (`App.js`, `AppNavigator.js`, all 20 screens).

## 6. Known Limitations
- Android/iOS platforms do not provide a universal API to detect or force-disable Developer Options across all OEM devices; mock-location signals and Play Integrity hooks are enforced via configurable policy rather than claiming tamper-proof GPS.
- In local single-node dev without `REDIS_URL`, rate limiting and caching fall back to an in-process store (not shared across horizontal Node instances until `REDIS_URL` is provided).
