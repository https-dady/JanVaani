# JanVaani — Issue Lifecycle, Routing & Automated Escalation Policy

## 1. Issue Status Lifecycle

1. `REPORTED` — Initial state after live-camera submission, coordinate verification, and automatic jurisdiction routing.
2. `SEEN_BY_AUTHORITY` — Assigned authority opened/acknowledged the report.
3. `IN_PROGRESS` — Authority started field inspection or repair work.
4. `RESOLUTION_SUBMITTED` — Authority uploaded live-camera resolution evidence at location; awaiting ML pre-check transition.
5. `PENDING_CITIZEN_VERIFICATION` — ML comparison completed; 3-day verification window opened for original citizen.
6. `SOLVED` — Original reporting citizen accepted resolution.
7. `REJECTED_REOPENED` — Original reporting citizen rejected resolution with fresh live-camera photo evidence.
8. `ESCALATED` — Automatically escalated due to missed SLA timeline (Day 3 / 5 / 7 / 9).
9. `VERIFICATION_EXPIRED` — 3-day citizen verification window elapsed without response; flagged for administrative review (never auto-marked `SOLVED`).

## 2. Automatic Authority Routing

When an issue is created at `[lng, lat]`:
1. Query `wards` with `{ boundary: { $geoIntersects: { $geometry: { type: "Point", coordinates: [lng, lat] } } }, isActive: true }`.
2. Fallback: If no polygon matches (unmapped peripheral area), query `jurisdictions` or nearest active `ward` centroid within configured fallback radius (`FALLBACK_WARD_MAX_METERS`, default 15 km), flagging `routingMethod: "NEAREST_CENTROID"` for Super Admin review.
3. Resolve `blockId`, `nagarPalikaId`, `departmentId` (mapped from `category`), and active `WARD_AUTHORITY` for that ward.

## 3. Server-Side Escalation Timeline

All clocks rely strictly on server UTC timestamps (`createdAt`, `nextEscalationAt`, `lastActionAt`).

| Milestone | Elapsed Without Resolution/Progress | Target Level | Actions Executed |
|---|---|---|---|
| **Day 0** | 0h | `Level 0` (Ward Authority) | Issue routed to Ward Authority; `nextEscalationAt = Day 3`. |
| **Day 3** | 72h (if still `REPORTED` or unacknowledged/stalled) | `Level 1` (Block Authority) | Status -> `ESCALATED`, assigned/copied to Block Authority, `EscalationHistory` recorded, notifications dispatched. |
| **Day 5** | 120h | `Level 2` (Nagar Palika Head) | Escalated to Nagar Palika Head, notifications dispatched. |
| **Day 7** | 168h | `Level 3` (NP Admin Alert + Super Admin Monitoring) | High-priority alert visible in Super Admin Escalation Monitor + NP Head. |
| **Day 9** | 216h | `Level 4` (Super Admin + Public Awareness) | `isHighlyEscalated = true`, notifies Super Admin, generates anonymized awareness post for X/Instagram/Facebook/Threads (`SocialMediaIntegration`), triggers official publishing workflow. |

### Escalation Stop & Reopen Policy
- **Stop Conditions**: Issues in `SOLVED`, `RESOLUTION_SUBMITTED`, `PENDING_CITIZEN_VERIFICATION`, or `VERIFICATION_EXPIRED` are never escalated by the Day 3/5/7/9 sweep.
- **In-Progress Grace**: Once an authority transitions an issue to `IN_PROGRESS` with a valid ETA, Day 3 acknowledgment escalation is satisfied, while overall SLA/Day 5–9 resolution thresholds continue tracking if unresolved beyond SLA.
- **Reopened Policy (`REJECTED_REOPENED`)**: When a citizen rejects a submitted resolution with fresh evidence:
  - `reopenedCount += 1`
  - Issue is immediately flagged for dispute review (`isDisputed = true`)
  - Immediate notifications sent to **Ward Authority, Block Authority, Nagar Palika Head, and Super Admin**
  - Fast-track escalation SLA is set (`nextEscalationAt = now + 48 hours`), jumping directly to `Level 2` (Nagar Palika Head) on first miss or `Level 4` (Super Admin) if reopened >= 2 times.
