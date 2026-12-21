# JanVaani — Role-Based Access Control & Jurisdiction Hierarchy

## 1. Account Categories

| Role | Self-Registration | Created By | Scope |
|---|---|---|---|
| `SUPER_ADMIN` | Disabled | Secure CLI / Seed Bootstrap | All Nagar Palikas, Blocks, Wards, Departments, Citizens (incl. audited PII access) |
| `AUTHORITY` (`NAGAR_PALIKA_HEAD`) | Disabled | `SUPER_ADMIN` | Assigned `nagarPalikaId` + all Blocks & Wards inside it |
| `AUTHORITY` (`BLOCK_AUTHORITY`) | Disabled | `NAGAR_PALIKA_HEAD` (same NP) or `SUPER_ADMIN` | Assigned `blockId` + all Wards inside it |
| `AUTHORITY` (`WARD_AUTHORITY`) | Disabled | `BLOCK_AUTHORITY` (same Block) or higher | Assigned `wardId` only |
| `CITIZEN` | Mobile + OTP Signup | Self | Own reports, public anonymized feed, hype, comments, resolution verification on own issues |

## 2. Backend Enforcement Rules

1. **Zero Client Trust**: Jurisdiction filters in `GET /issues`, `GET /analytics/*`, `PATCH /issues/:id/status`, `POST /authorities`, etc., are injected directly from `req.authorityProfile` resolved from the JWT.
2. **Cross-Jurisdiction Denial**: Direct access to `/issues/:id` by an authority whose `nagarPalikaId`/`blockId`/`wardId` does not contain the issue returns `403 Forbidden`.
3. **Authority Creation Matrix**:
   - `SUPER_ADMIN` → can create `NAGAR_PALIKA_HEAD`, `BLOCK_AUTHORITY`, `WARD_AUTHORITY`.
   - `NAGAR_PALIKA_HEAD` → can ONLY create `BLOCK_AUTHORITY` (and optionally `WARD_AUTHORITY` within their NP) inside `req.authorityProfile.nagarPalikaId`; `parentAuthorityId` is linked automatically.
   - `BLOCK_AUTHORITY` → can ONLY create `WARD_AUTHORITY` inside `req.authorityProfile.blockId`; `parentAuthorityId` is linked automatically.
   - `WARD_AUTHORITY` & `CITIZEN` → cannot create authority accounts (`403`).
4. **Citizen Identity Isolation**:
   - Every response serializer for Citizens and Authorities omits `PrivateIdentity`, `mobileNumber`, `fullName`, and `passwordHash`.
   - `GET /api/v1/admin/citizens/:id/identity` requires `role === 'SUPER_ADMIN'` AND a `reason` query/header parameter, and appends an `AuditLog` entry before returning PII.
