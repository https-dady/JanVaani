# JanVaani — Security Audit & Verification Report (`SECURITY_AUDIT.md`)

**Audit Scope:** Backend (`Node.js` / `Express` / `Mongoose`), ML Service (`FastAPI`), Admin Web (`React` / `Vite`), Mobile Client (`React Native` / `Expo`).  
**Date:** 2026-12-22  

---

## 1. Citizen Privacy & PII Isolation (Critical Requirement)

- **Schema Separation:** Personal citizen data (`fullName`, `mobileNumber`, email, verified OTP channel) is stored separately in `PrivateIdentity` (`privateidentities`), linked by `userId` and excluded from `CitizenProfile` and `Issue` feed queries.
- **Response Sanitization (`backend/src/utils/sanitize.js`):** Public feeds, map markers, multi-photo posts (`mediaUrls`), comments (`authorAvatarInitials`, `authorAvatarColor`), anonymized share payloads, and all municipal authority dashboards render reporter identity strictly as `"JanVaani User"` (`PUBLIC_REPORTER_NAME`, deterministic non-PII `handle`, `avatarInitials: 'JV'`, `avatarColor`, `avatarUrl: null`, `isAnonymous: true`).
- **Audited Super Admin PII Access:** Only `SUPER_ADMIN` can query citizen real identities (`GET /api/v1/admin/citizens/:id/private-identity` with mandatory reason), creating an immutable `ACCESS_PRIVATE_IDENTITY` entry in `AuditLog`.
- **Direct API & UI Verification:**
  - Verified in `janvaani.test.js` (`13/13`, including anonymized share metadata and multi-photo feeds; `Ward`, `Block`, `Nagar Palika Head`, and public routes cannot view citizen names/phone numbers).
  - Verified in live cross-user Social API verification (`seed_and_verify_social_api.py` on `:5055`) and Mobile Web QA (`390x844`): comments authored by another citizen (`Vikram`) rendered to `Maya` as `"JanVaani User"`, and copied share URLs (`http://127.0.0.1:5055/issues/...`) exposed zero citizen PII.
  - Verified live in Admin Web Browser QA: revealing `Maya Rao` (`+919876543210`) under Super Admin wrote a corresponding `ACCESS_PRIVATE_IDENTITY` row in `AuditLogsPage`.

---

## 2. Authentication, OTP & Session Security

- **Mobile-Number-First Auth:** Citizen signup (`POST /auth/citizen/signup/request-otp`, `/verify-otp`), login (`POST /auth/login`), and recovery (`POST /auth/forgot-password/request-otp`, `/reset`) validate normalized `+91`/E.164 phone numbers and password strength via Zod.
- **Password Hashing:** `bcryptjs` (cost factor `12`) hashes all user passwords.
- **OTP Controls (`otpService.js`):** 6-digit OTPs hashed in persistence with configured expiry (`OTP_EXPIRY_SECONDS=300`), max verification attempts (`OTP_MAX_ATTEMPTS=5`), resend cooldown (`OTP_RESEND_COOLDOWN_SECONDS=60`), and route rate limiters (`otpLimiter`: 10 requests / 300s per `ip:mobileNumber`; `loginLimiter`: 25 requests / 300s per `ip:mobileNumber`).
- **JWT & Refresh Token Rotation (`tokenService.js`, `auth.js`):**
  - Short-lived access tokens (`15m`) carry `sub`, `role`, and `tokenVersion` (`tv`).
  - Refresh tokens (`30d`) are SHA-256 hashed in `Session`, tied to `familyId`, and rotated on use. Replay of a previously rotated refresh token triggers family revocation and `tokenVersion` increment (`revokeAllUserSessions`).
  - **Cache Invalidation Integrity:** `invalidateAuthCache(userId)` synchronously removes `cache:auth:user:<id>` whenever `revokeAllUserSessions`, `updateCitizenStatus`, or `updateAuthorityAccount` executes, ensuring suspended/reset sessions fail immediately (`401`/`403`) rather than waiting 15 seconds.

---

## 3. Authorization, RBAC & Jurisdiction Isolation

- **Role Matrix Verified:**
  - `CITIZEN` attempting `GET /api/v1/admin/citizens` -> **Rejected (`403`)**.
  - `CITIZEN` attempting `GET /api/v1/authority/issues` -> **Rejected (`403`)**.
  - `CITIZEN` or `AUTHORITY` attempting `/api/v1/moderation/cases` or other Super Admin moderation routes -> **Rejected (`403`)** (Authorities never see private citizen moderation/strike history).
  - `AUTHORITY` or `SUPER_ADMIN` attempting Citizen `PATCH /api/v1/auth/me/preferences` (e.g. push registration) -> **Rejected (`403`)** and blocked client-side for non-citizens.
  - `WARD_AUTHORITY` (Ward 1, Roads) attempting `PATCH /api/v1/issues/:ward2IssueId/status` or accessing another department's issue -> **Rejected (`403`)** (`buildAuthorityScopeFilter` + `canAuthorityAccessIssue`).
  - `SUSPENDED` citizen attempting to create issues, hype, or comment -> **Rejected (`403 ACCOUNT_SUSPENDED`)** by `requireNotSuspended`, while preserving read access, notifications, resolution verification, and `POST /api/v1/moderation/appeals` (Strike 2 cooldown enforced with `403 ACCOUNT_TEMP_RESTRICTED`).
  - `WARD_AUTHORITY` querying `GET /api/v1/admin/jurisdictions/wards` -> **Fixed in Audit (`filter._id = wardId`)** so Ward 2 is never leaked to Ward 1.
  - `BLOCK_AUTHORITY` attempting horizontal/upward provisioning (`POST /api/v1/authority/accounts` with `authorityLevel: BLOCK_AUTHORITY`) -> **Rejected (`403`)**.
  - Public `SUPER_ADMIN` registration route -> **Does not exist** (`bootstrapSuperAdmin` only).

---

## 4. Input Validation, Injection, CORS & File Upload Defense

| Vulnerability Vector | Findings & Status | Evidence |
|---|---|---|
| **CORS Policy** | **Fixed (was P0):** Removed fallback `callback(null, true)`; untrusted origins receive no `Access-Control-Allow-Origin`. | `security-and-edge-cases.test.js` (`https://evil-attacker.example` vs `http://localhost:5173`). |
| **NoSQL / Mongo `$regex` / ReDoS** | **Fixed (was P0):** Escaped all regex metacharacters (`escapeRegex`, 80 char max) on search inputs + Zod object typing rejects `{ "$ne": null }`. | `GET /issues/feed?search=[unclosed((((.*)*)*))` -> `200`; `POST /auth/login` with `$ne` object -> `400 VALIDATION_ERROR`. |
| **Production Secret Defaults** | **Fixed (was P0):** `validateProductionConfig()` blocks server startup if `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ML_SERVICE_TOKEN`, or `SEED_SUPER_ADMIN_PASSWORD` remain at dev defaults in `NODE_ENV=production`. | Verified via `backend/src/config/env.js` & Vitest. |
| **File Upload Validation** | Verified MIME allowlist (`JPEG`, `PNG`, `WEBP`, `HEIC`), 8 MB Multer limit, and magic-byte header verification (`saveEvidenceMedia`). Disguised HTML/XSS scripts and 9 MB payloads fail cleanly with `400`. | `security-and-edge-cases.test.js` (`xss.png` -> `400`, `9MB` -> `400 UPLOAD_ERROR`). |
| **Malformed JSON Parsing** | **Fixed:** Express `body-parser` syntax errors map cleanly to `400 INVALID_JSON` instead of leaking stack/returning `500`. | `security-and-edge-cases.test.js` (`{broken_json` -> `400`). |
| **Service-to-Service Auth (`:8000`)** | `ml-service` enforces `X-ML-Service-Key` matching `ML_SERVICE_TOKEN` across endpoints (`/health`, `/analyze-report`, `/classify-image`, `/detect-duplicate`, `/verify-resolution`). | Direct probe without key returned `401 Unauthorized ML service request`; Pytest `test_auth_required` passes. |
| **HTTP Headers & Rate Limiting** | `helmet()` enabled; global `/api/v1` IP limiter capped at `240 req / 60s` (`429 TooManyRequestsError` verified cleanly with `240` allowed / `40` blocked in 280 burst). | `LOAD_TEST_REPORT` rate-limit verification. |

---

## 5. Honest Security Limitations Requiring Pre-Production Configuration

1. **Google Play Integrity Server-Side Token Decryption:** Client telemetry and mock-location flags (`isMocked`, `developerOptionsEnabled`, capture distance) are evaluated cleanly on backend (`integrityService.js`), but Google Play Integrity token decryption requires configuring `GOOGLE_CLOUD_PROJECT_NUMBER` + service account API access in Google Play Console before hard-enforcing cryptographic Play Integrity verdicts on production Android builds.
2. **Distributed Rate Limiting Behind CGNAT / Proxies:** Global `/api/v1` rate limit currently keys solely on `req.ip` (`240 req / 60s`). Deployments behind reverse proxies require explicit Express `trust proxy` configuration and, for large municipal Wi-Fi / CGNAT hubs, keying authenticated read limits per `userId` alongside Redis Cluster (`REDIS_URL`).
3. **Production `.env` Secret Provisioning:** `.env.example` intentionally contains placeholder strings; operators must supply 64+ character cryptographic secrets before booting with `NODE_ENV=production`.
