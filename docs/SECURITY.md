# JanVaani Security Architecture & Controls

## 1. Citizen Privacy & PII Isolation
- Real citizen identity (`fullName`, `mobileNumber`, verification channel) is isolated in the `private_identities` MongoDB collection.
- All citizen-facing feeds, issue detail responses, comments, authority dashboards, and Day-9 social media awareness posts serialize reporter metadata strictly as `{ displayName: "JanVaani User", isAnonymous: true }`.
- Only `SUPER_ADMIN` can invoke `GET /api/v1/admin/citizens/:id/identity`, which mandates a non-empty `reason` parameter and writes an immutable `AuditLog` entry (`ACCESS_PRIVATE_IDENTITY`).

## 2. Authentication & Session Security
- Passwords hashed with `bcryptjs` (12 salt rounds).
- Account lockout triggered after 6 consecutive failed logins (15-minute cooldown).
- OTP verification uses HMAC-SHA256 hashed 6-digit codes stored with TTL (`300s`), max 5 verification attempts, and 60s resend cooldown.
- JWT access tokens (15m TTL) paired with rotating refresh tokens stored as SHA-256 hashes in `sessions` with family-based reuse detection: presenting a previously rotated refresh token immediately revokes the entire token family.
- Password resets increment `User.tokenVersion` and revoke all active sessions.

## 3. Role & Jurisdiction Isolation
- Three primary roles: `SUPER_ADMIN`, `AUTHORITY` (`NAGAR_PALIKA_HEAD`, `BLOCK_AUTHORITY`, `WARD_AUTHORITY`), `CITIZEN`.
- Authority creation enforces strict parent-child hierarchy (`SUPER_ADMIN -> NP Head -> Block -> Ward`).
- All authority queries and mutations inject jurisdiction filters directly from the verified database `AuthorityProfile` tied to the JWT—never trusting client-supplied jurisdiction IDs.

## 4. Live Camera, GPS & Device Integrity Limitations
- Mobile capture invokes `expo-camera` directly without default gallery upload.
- Uploaded files are verified via magic-byte inspection (JPEG/PNG/WEBP/HEIC) and SHA-256 checksums.
- Server validates capture timestamp freshness, capture-vs-issue Haversine proximity, GPS accuracy, mock-location flags, emulator flags, and Play Integrity status.
- **Explicit Engineering Limitation**: No mobile OS permits third-party apps to reliably detect or force-disable Android Developer Options across all OEM ROMs without hardware-backed Play Integrity API attestation (`GOOGLE_CLOUD_PROJECT_NUMBER` + Google Cloud credentials). When attestation credentials are absent, suspicious signals are flagged or rejected according to the configurable `INTEGRITY_POLICY`.

## 5. Rate Limiting & Service Auth
- Redis-backed rate limiters protect OTP endpoints, login, reporting, and general API routes.
- FastAPI ML service enforces constant-time `X-ML-Service-Key` verification.
