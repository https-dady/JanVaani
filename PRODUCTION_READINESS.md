# JanVaani — Production Readiness & Feature Completion (`PRODUCTION_READINESS.md`)

**Assessment Date:** 2026-12-22  
**Overall Readiness Verdict:** **Staged / Pre-Production Ready** — Core civic workflows, Instagram-inspired Social Feed, OpenStreetMap + MapLibre maps, security boundaries, DB schemas, real CLIP inference, web/mobile bundles, and single-node performance optimizations are implemented and verified; external third-party credentials, multi-instance Redis/MongoDB deployment, Docker engine verification, and on-device native APK testing remain deployment prerequisites.

---

## 1. Feature Completion & Verification Classification

### A. Fully Implemented & Passed Testing
- **Mobile-Number Citizen Auth, OTP & Token Rotation:** Verified across Vitest (`13/13`), live API, and Citizen Mobile Web (`Login`, `CreateAccount`, `ForgotPassword` OTP flow).
- **Citizen Anonymity & Private Identity Separation:** Public and all authority endpoints strictly return `"JanVaani User"` (with non-PII `handle`/`avatarInitials`/`avatarColor`); audited Super Admin PII reveal creates `AuditLog` (`ACCESS_PRIVATE_IDENTITY`).
- **3-Tier Municipal Authority Hierarchy & Geo-Routing:** `SUPER_ADMIN` -> `NAGAR_PALIKA_HEAD` -> `BLOCK_AUTHORITY` -> `WARD_AUTHORITY` backend enforcement + `$geoIntersects` Ward polygon routing verified end-to-end.
- **Instagram-Inspired Civic Social Feed, Multi-Photo Carousels, Comments & Sharing:** Verified across Backend Vitest (`13/13`), `seed_and_verify_social_api.py` (`11` issues / 2 pages / cross-user comments), Mobile Jest (`6/6`), and Mobile Web Chrome QA (`390x844`): infinite-scroll `HomeScreen`, `IssueFeedCard` evidence carousels + `FullScreenMediaModal` lightbox, expandable `Read more`, `Relevant`/`Latest`/`Nearby`/`Most Hyped` sorting, 10 category chips, optimistic Hype with reload persistence, anonymized share links, and `ProfileScreen` stats.
- **OpenStreetMap + MapLibre GL Discovery & Feed Integration:** Bounded viewport queries (`$geoWithin`), zoom clustering, severity markers, status/severity filtering, interactive preview cards, Admin Web `GeoHeatmapCanvas` (`0` console errors across `5174` Overview & Map Analytics), Mobile Web `NativeMapPanel` (`353.33 x 498` canvas, `ResizeObserver`), and bidirectional `Home -> Details -> View on map -> Open post →` round-trip. Native Android/iOS module (`NativeMapPanel.native.js` via `react-native-webview` + `react-native-maps` `<UrlTile>` fallback) compiles cleanly in Android/iOS `.hbc` exports.
- **Live Camera Evidence & Integrity Signals:** Capture timestamp freshness, capture-vs-issue Haversine comparison, mock-GPS/emulator rejection signals, atomic citizen verification accept/reject, and Super Admin dispute resolution.
- **Automatic Day 3 -> 5 -> 7 -> 9 Escalation & 3-Day Verification Expiry:** Server-side clock sweeps verified idempotent across Vitest suites.
- **Analytics & Critical Zone Detection:** Normalized authority SLA comparisons and weighted hotspot density scoring across all 15 Admin/Authority Web dashboard views.
- **CLIP Service Integration (`civic_analyzer.py` + FastAPI):** Persistent DB-backed duplicate matching + `openai/clip-vit-base-patch32` classification & resolution comparison verified both standalone (`6/6` Pytest in `22.82s`) and live `:5000 <-> :8000`.

### B. Implemented Interfaces Requiring External Credentials
| Integration | Code Status | Required Configuration (`.env`) |
|---|---|---|
| **WhatsApp Business Cloud API OTP** | Full Graph API client in `otpService.js`; uses `DEV_PREVIEW` fallback when unconfigured | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_OTP_TEMPLATE_NAME` |
| **SMS Fallback OTP (Twilio / MSG91)** | Twilio & MSG91 HTTP adapters implemented in `otpService.js` | `SMS_PROVIDER`, `TWILIO_*` or `MSG91_*` |
| **Official Day-9 Social Publishing** | X, Facebook, Instagram, Threads adapters in `socialMediaService.js` (`MANUAL_REQUIRED` safe fallback) | `SOCIAL_AUTO_PUBLISH_DAY9`, `X_BEARER_TOKEN`, `X_ACCESS_TOKEN`, `META_GRAPH_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID`, `INSTAGRAM_BUSINESS_ID`, `THREADS_USER_ID` |
| **Google Play Integrity Server Decryption** | Client signal evaluation implemented in `integrityService.js`; Google token decryption awaits Play Console API credentials | `GOOGLE_CLOUD_PROJECT_NUMBER`, `PLAY_INTEGRITY_PACKAGE_NAME`, GCP service account |
| **Push Notifications** | Device token registration & dispatch hooks implemented | `EXPO_PUSH_ACCESS_TOKEN`, `FCM_SERVER_KEY` |
| **S3 Cloud Object Storage** | `STORAGE_DRIVER=local` verified live; `STORAGE_DRIVER=s3` explicitly throws configuration error until `@aws-sdk/client-s3` + credentials are attached | `STORAGE_DRIVER=s3`, `S3_*`, `CDN_BASE_URL` |

### C. Features Requiring Fine-Tuned / Domain-Trained ML Models
- Base `openai/clip-vit-base-patch32` provides zero-shot classification (verified strong on potholes, garbage, lighting) and visual similarity embeddings, **but** fine-grained Indian civic categories (`DRAINAGE_COVER`, `DRAINAGE_OVERFLOW`, `WATERLOGGING`, `PUBLIC_TRANSPORT`) use zero-shot prompt heuristics (`ML_CONF_THRESHOLD=0.55`). Custom fine-tuning on labeled municipal imagery is recommended before relying on fully autonomous category triage without citizen/authority confirmation.

### D. Features Awaiting Deployment Configuration & Known Limitations
1. **Horizontal Scaling for 500–1,000+ Concurrent Active Users (`< 500ms` P95 SLA):**
   - Verified single-node Node.js capacity: `0%` errors at `100` VUs (`p95=244.94 ms`, `163 RPS`) and `500` VUs (`p95=2980.55 ms`, `197.5 RPS`), `0.87%` timeout errors at `1,000` VUs (`p95=6690 ms`), and `0%` error viral spike (`1,200` VUs).
   - For strict sub-second `p95` at `500–1,000+` active users, production deployment MUST run multiple Node worker replicas (e.g., `4–8` containers/PM2 workers) behind Nginx/ALB with external **Redis** (`REDIS_URL` sharing rate limits, auth cache, and Socket.IO `@socket.io/redis-adapter`) and dedicated managed **MongoDB 7.0** replica set.
2. **ML GPU / Replicated Scaling:** CPU CLIP handles `~12 RPS` concurrently (`1.25s` per 15-image wave); deploy `ml-service` with GPU inference or multiple Uvicorn workers behind an internal load balancer.
3. **Native Mobile Store / APK & On-Device Runtime Validation:** Web (`1,043` modules, `3.43 MB`), Android (`1,279` modules, `4.17 MB` `.hbc`), and iOS (`1,279` modules, `4.15 MB` `.hbc`) Metro bundles export cleanly; native EAS/Gradle store signing requires adding `app.json` icon/splash image assets, running EAS Build / Xcode / Gradle, and executing on-device QA for native `Share.share` sheets and `NativeMapPanel.native.js` (`react-native-webview`) which remain unexecuted on an Android emulator/physical phone.
4. **Docker & Container Verification:** `docker-compose.yml` and per-service `Dockerfile`s (including `admin-web/nginx.conf` SPA routing) are configured and inspected; container image builds were not executed on this workstation because Docker Desktop engine was stopped (note also host ports `5000`/`5173` had an existing listener requiring `:5055`/`:5174` during live dev checks).

---

## 2. Production Launch Checklist

- [ ] Provision managed MongoDB 7.0 replica set (`MONGO_URI`) and Redis 7.4 cluster (`REDIS_URL`).
- [ ] Replace all dev secrets in `.env` (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ML_SERVICE_TOKEN`, `SEED_SUPER_ADMIN_PASSWORD`) — verified enforced by `validateProductionConfig()` when `NODE_ENV=production`.
- [ ] Configure `CORS_ORIGINS`, `PUBLIC_API_BASE_URL`, `VITE_API_URL`, and `EXPO_PUBLIC_API_URL` for production TLS domains and enable Express `trust proxy` if behind ALB/Nginx.
- [ ] Supply WhatsApp Business / SMS OTP, Play Integrity, S3/CDN, Push, and official Day-9 social credentials.
- [ ] Deploy Backend (multi-replica >= 4 workers), ML Service (GPU or >= 4 workers), and Admin Web Nginx container; execute `load-tests/k6/janvaani-load-test.js` against staging to verify cluster P95 SLO before public launch.
