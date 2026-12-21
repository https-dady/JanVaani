# JanVaani — Production Readiness & Feature Completion (`PRODUCTION_READINESS.md`)

**Assessment Date:** 2026-12-21  
**Overall Readiness Verdict:** **Staged / Pre-Production Ready** — Core civic workflows, security boundaries, DB schemas, real CLIP inference, web/mobile bundles, and single-node performance optimizations are implemented and verified; external third-party credentials, multi-instance Redis/MongoDB deployment, and native store builds remain deployment prerequisites.

---

## 1. Feature Completion & Verification Classification

### A. Fully Implemented & Passed Testing
- **Mobile-Number Citizen Auth, OTP & Token Rotation:** Verified across Vitest (`12/12`), live API, and Citizen Mobile Web (`Login`, `CreateAccount`, `ForgotPassword` OTP flow).
- **Citizen Anonymity & Private Identity Separation:** Public and all authority endpoints strictly return `"JanVaani User"`; audited Super Admin PII reveal creates `AuditLog` (`ACCESS_PRIVATE_IDENTITY`).
- **3-Tier Municipal Authority Hierarchy & Geo-Routing:** `SUPER_ADMIN` -> `NAGAR_PALIKA_HEAD` -> `BLOCK_AUTHORITY` -> `WARD_AUTHORITY` backend enforcement + `$geoIntersects` Ward polygon routing verified end-to-end.
- **Civic Social Feed, Hype, Comments, Replies & Sharing:** Persistent engagement, trending & nearby feeds, atomic Hype deduplication, comments/replies/edits/deletes, anonymized share links.
- **Progressive Map Discovery:** Bounded viewport queries (`$geoWithin`), zoom clustering, severity markers, status/severity filtering, interactive preview cards in Admin Web and Mobile Explore.
- **Live Camera Evidence & Integrity Signals:** Capture timestamp freshness, capture-vs-issue Haversine comparison, mock-GPS/emulator rejection signals, atomic citizen verification accept/reject, and Super Admin dispute resolution.
- **Automatic Day 3 -> 5 -> 7 -> 9 Escalation & 3-Day Verification Expiry:** Server-side clock sweeps verified idempotent across Vitest suites.
- **Analytics & Critical Zone Detection:** Normalized authority SLA comparisons and weighted hotspot density scoring across all 15 Admin/Authority Web dashboard views.
- **CLIP Service Integration (`civic_analyzer.py` + FastAPI):** Persistent DB-backed duplicate matching + `openai/clip-vit-base-patch32` classification & resolution comparison verified both standalone (`6/6` Pytest) and live `:5000 <-> :8000`.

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
3. **Native Mobile Store / APK Build:** Android & iOS Metro `.hbc` bundles export cleanly (`1,271` modules), while full native EAS/Gradle store signing requires adding `app.json` icon/splash image assets, `GOOGLE_MAPS_API_KEY` for `react-native-maps` on Android devices, and running EAS Build / Xcode / Gradle on target build runners.
4. **Docker & Container Verification:** `docker-compose.yml` and per-service `Dockerfile`s are configured and inspected; container image builds were not executed on this workstation because Docker Desktop engine was stopped.

---

## 2. Production Launch Checklist

- [ ] Provision managed MongoDB 7.0 replica set (`MONGO_URI`) and Redis 7.4 cluster (`REDIS_URL`).
- [ ] Replace all dev secrets in `.env` (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ML_SERVICE_TOKEN`, `SEED_SUPER_ADMIN_PASSWORD`) — verified enforced by `validateProductionConfig()` when `NODE_ENV=production`.
- [ ] Configure `CORS_ORIGINS`, `PUBLIC_API_BASE_URL`, `VITE_API_URL`, and `EXPO_PUBLIC_API_URL` for production TLS domains and enable Express `trust proxy` if behind ALB/Nginx.
- [ ] Supply WhatsApp Business / SMS OTP, Play Integrity, S3/CDN, Push, and official Day-9 social credentials.
- [ ] Deploy Backend (multi-replica >= 4 workers), ML Service (GPU or >= 4 workers), and Admin Web Nginx container; execute `load-tests/k6/janvaani-load-test.js` against staging to verify cluster P95 SLO before public launch.
