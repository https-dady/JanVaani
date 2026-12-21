# JanVaani — REST & Socket.IO API Specification

Base URL: `/api/v1`

## 1. Authentication (`/auth`)
- `POST /auth/citizen/signup/request-otp` — Validate name, unique mobile, password strength; send OTP via WhatsApp Business (fallback SMS).
- `POST /auth/citizen/signup/verify-otp` — Verify OTP, create `User`, `PrivateIdentity`, `CitizenProfile`, return JWT access & refresh tokens.
- `POST /auth/login` — Authenticate with `mobileNumber` (or admin `identifier`) + `password`; issue rotated refresh token family.
- `POST /auth/forgot-password/request-otp` — Send OTP to verified mobile number.
- `POST /auth/forgot-password/reset` — Verify OTP, update password hash, revoke all active refresh sessions.
- `POST /auth/refresh` — Rotate refresh token; detect reuse and revoke token family on compromise.
- `POST /auth/logout` — Revoke current session.
- `GET /auth/me` — Return sanitized profile (`Public` / `Authority` / `Super Admin` — never raw PII for others).

## 2. Issues, Map Discovery & Reporting (`/issues`)
- `GET /issues/feed` — Paginated community feed (`sort=trending|recent|nearby`, `category`, `status`, `lat`, `lng`, `radiusM`).
- `GET /issues/map` — Progressive bounding-box query (`minLng`, `minLat`, `maxLng`, `maxLat`, `zoom`, `category`, `severity`, `status`) returning clustered or individual markers.
- `POST /issues/precheck` — Multipart upload (live camera image + GPS + device integrity payload); calls ML `/analyze-report` and returns category suggestion, confidence, duplicate candidates, and integrity status without creating an issue.
- `POST /issues` — Create new civic issue with live camera photo, GPS verification, `DeviceIntegrityRecord`, auto-routing to Ward/Block/NP/Department, and Day 3 escalation schedule.
- `GET /issues/my` — Citizen's own reports with summary counts (`total`, `open`, `resolved`) and status filter (`PENDING`, `IN_PROGRESS`, `ESCALATED`, `RESOLVED`).
- `GET /issues/:id` — Full issue detail, public tracking timeline, SLA countdown, anonymized reporter (`JanVaani User`), comments preview, resolution verification status.
- `POST /issues/:id/hype` — Toggle/add active hype (1 per citizen per issue; updates `hypeCount` transactionally).
- `DELETE /issues/:id/hype` — Remove hype.
- `POST /issues/:id/comments` — Create comment or reply (`parentCommentId`).
- `PATCH /issues/comments/:commentId` — Edit own comment.
- `DELETE /issues/comments/:commentId` — Delete own comment.
- `POST /issues/:id/share` — Track share event & return canonical share metadata.

## 3. Authority Actions & Resolution Verification (`/authority` & `/issues/:id/...`)
- `GET /authority/issues` — Jurisdiction-scoped issues for Ward / Block / Nagar Palika Head.
- `PATCH /issues/:id/status` — Update status (`SEEN_BY_AUTHORITY`, `IN_PROGRESS`) with public note & optional internal note.
- `POST /issues/:id/resolution` — Authority submits live camera photo + GPS + description; validates distance tolerance & calls ML `/verify-resolution`; sets 3-day `PENDING_CITIZEN_VERIFICATION`.
- `POST /issues/:id/verify` — Original reporting citizen submits `ACCEPT` (`-> SOLVED`) or `REJECT` with mandatory fresh live camera photo + GPS (`-> REJECTED_REOPENED` + notifies all 4 hierarchy tiers).

## 4. Hierarchy & Platform Administration (`/admin` & `/authorities`)
- `POST /authorities` — Create subordinate authority (`SUPER_ADMIN` -> `NAGAR_PALIKA_HEAD`; `NAGAR_PALIKA_HEAD` -> `BLOCK_AUTHORITY`; `BLOCK_AUTHORITY` -> `WARD_AUTHORITY`).
- `GET /authorities` — List authorities scoped to caller's jurisdiction.
- `PATCH /authorities/:id` — Update active status / department / reassignment within scope.
- `GET /admin/jurisdictions/*` & `POST|PATCH /admin/jurisdictions/nagar-palikas|blocks|wards|departments` — Super Admin jurisdiction & department management.
- `GET /admin/citizens` — Super Admin anonymized citizen overview.
- `GET /admin/citizens/:id/identity` — Super Admin audited PII reveal (`AuditLog` mandatory).
- `GET /admin/escalations`, `GET /admin/disputes`, `GET /admin/audit-logs`, `GET /admin/integrity-flags`, `GET /admin/ml-health`.
- `GET /admin/social-posts`, `POST /admin/social-posts/:id/approve`, `POST /admin/social-posts/:id/publish`, `POST /admin/social-posts/:id/mark-manual`.

## 5. Analytics & Notifications (`/analytics`, `/notifications`)
- `GET /analytics/overview` — Jurisdiction-scoped summary metrics & trends.
- `GET /analytics/critical-zones` — Population/area/severity-normalized critical zone clustering & GeoJSON heatmap points.
- `GET /analytics/authority-performance` — Normalized SLA, resolution time, citizen-confirmation & reopen metrics.
- `GET /notifications` — User/authority notifications + `PATCH /notifications/:id/read` + `POST /notifications/read-all`.

## 6. Socket.IO Events
- Room subscriptions: `user:<userId>`, `issue:<issueId>`, `jurisdiction:<wardId|blockId|nagarPalikaId|super_admin>`
- Events: `notification:new`, `issue:created`, `issue:status_updated`, `issue:hyped`, `issue:commented`, `issue:escalated`, `issue:resolution_submitted`, `issue:verified`.
