# JanVaani — MongoDB Database Architecture

All 21 required collections are implemented via Mongoose schemas in `backend/src/models/`.

## Collections Inventory

1. **`users`**: Core authentication credentials (`mobileNumber`, `email` optional for admin/authorities, `passwordHash`, `role`, `isVerified`, `status`, `failedLoginAttempts`, `lockedUntil`). Refresh token families stored in `sessions` / Redis & User tokenVersion.
2. **`private_identities`**: Strictly isolated PII (`userId` unique, `fullName`, `mobileNumber`, `alternatePhone`, `identityAccessCount`, `lastAccessedAt`). Protected at service & route layers; never joined into public/authority queries.
3. **`citizen_profiles`**: Public & community settings (`userId`, `publicDisplayName` = `"JanVaani User"`, `defaultWardId`, `defaultNagarPalikaId`, `anonymousByDefault`, `notificationPreferences`, `reputationStats`).
4. **`authority_profiles`**: Hierarchical authority metadata (`userId`, `authorityLevel`: `NAGAR_PALIKA_HEAD | BLOCK_AUTHORITY | WARD_AUTHORITY`, `employeeCode`, `designation`, `nagarPalikaId`, `blockId`, `wardId`, `departmentId`, `parentAuthorityId`, `createdBy`, `isActive`).
5. **`nagar_palikas`**: Municipal jurisdictions (`name`, `code`, `state`, `district`, `boundary` GeoJSON Polygon/MultiPolygon with `2dsphere` index, `centroid` GeoJSON Point, `population`, `areaSqKm`, `isActive`).
6. **`blocks`**: Administrative blocks within a Nagar Palika (`nagarPalikaId`, `name`, `code`, `boundary` `2dsphere`, `centroid`, `population`, `areaSqKm`).
7. **`wards`**: Finest administrative unit (`nagarPalikaId`, `blockId`, `wardNumber`, `name`, `code`, `boundary` `2dsphere`, `centroid`, `population`, `areaSqKm`).
8. **`departments`**: Civic departments (`name`, `code`, `handledCategories`, `slaHours`, `officialSocialHandles`: `{ x, instagram, facebook, threads }`).
9. **`issues`**: Core civic complaint (`issueCode` e.g. `JV-2081`, `reporterUserId`, `publicReporterName: "JanVaani User"`, `category`, `title`, `description`, `severity`, `status`, `location` GeoJSON Point `2dsphere`, `address`, `nagarPalikaId`, `blockId`, `wardId`, `departmentId`, `assignedAuthorityId`, `escalationLevel` 0..4, `isHighlyEscalated`, `slaDueAt`, `nextEscalationAt`, `hypeCount`, `commentCount`, `duplicateReportCount`, `imageEmbedding` float[512], `verificationDeadline`, `reopenedCount`).
10. **`issue_media`**: Photographic evidence (`issueId`, `mediaType`: `REPORT_EVIDENCE | RESOLUTION_EVIDENCE | REJECTION_EVIDENCE`, `url`, `storageKey`, `mimeType`, `sizeBytes`, `capturedAt`, `captureLocation` GeoJSON Point, `accuracyMeters`, `sha256`, `embedding` float[512], `integrityRecordId`).
11. **`hypes`**: One active hype per citizen per issue (`issueId`, `userId`, unique compound index `{ issueId: 1, userId: 1 }`).
12. **`comments`**: Threaded comments & replies (`issueId`, `authorUserId`, `authorDisplayName: "JanVaani User"`, `authorRole`, `parentCommentId`, `body`, `isEdited`, `editedAt`, `isDeleted`).
13. **`notifications`**: User/authority notifications (`recipientUserId`, `type`, `title`, `body`, `issueId`, `channelFlags`, `isRead`, `readAt`, `metadata`).
14. **`resolution_submissions`**: Authority evidence records (`issueId`, `authorityUserId`, `authorityLevel`, `mediaId`, `description`, `submittedAt`, `captureLocation`, `distanceFromIssueMeters`, `mlVerificationResult`).
15. **`verification_records`**: Citizen resolution verification decisions (`issueId`, `resolutionSubmissionId`, `citizenUserId`, `decision`: `PENDING | ACCEPTED | REJECTED | EXPIRED`, `rejectionMediaId`, `rejectionReason`, `decidedAt`, `expiresAt`).
16. **`issue_status_history`**: Immutable status transitions (`issueId`, `previousStatus`, `newStatus`, `changedByUserId`, `changedByRole`, `publicNote`, `internalNote`, `timestamp`).
17. **`escalation_history`**: Escalation audit trail (`issueId`, `fromLevel`, `toLevel`, `fromAuthorityId`, `toAuthorityId`, `triggerReason`, `escalatedAt`, `socialAlertTriggered`).
18. **`jurisdictions`**: Configurable routing rules & geospatial fallback envelopes (`nagarPalikaId`, `blockId`, `wardId`, `departmentMappings`, `boundary`, `priorityOrder`, `updatedBy`).
19. **`audit_logs`**: Security & compliance ledger (`actorUserId`, `actorRole`, `action`, `resourceType`, `resourceId`, `targetUserId`, `reason`, `ipAddress`, `userAgent`, `metadata`, `createdAt`).
20. **`social_media_integrations`**: Official platform account configs + Day-9 awareness posts (`platform`: `X | INSTAGRAM | FACEBOOK | THREADS`, `issueId`, `status`: `DRAFT | PENDING_APPROVAL | PUBLISHED | MANUAL_REQUIRED | FAILED`, `caption`, `authorityMentions`, `mediaUrl`, `externalPostId`, `externalPostUrl`, `approvedBy`, `publishedAt`, `errorMessage`).
21. **`device_integrity_records`**: Capture-time device & location verification (`userId`, `issueId`, `platform`, `isMockLocation`, `isEmulator`, `isRootedOrJailbroken`, `playIntegrityVerdict`, `gpsAccuracyMeters`, `captureDistanceMeters`, `captureTimestampDeltaMs`, `riskScore`, `policyAction`: `ALLOW | FLAG_FOR_REVIEW | REJECT`, `signals`).

## Key Indexes

- `issues`:
  - `{ location: "2dsphere" }` for progressive bounding-box (`$geoWithin: { $box: ... }`) & radius queries.
  - `{ wardId: 1, status: 1, createdAt: -1 }` for Ward Authority & My Issues filtering.
  - `{ blockId: 1, status: 1, escalationLevel: -1 }` for Block Authority & Escalations.
  - `{ nagarPalikaId: 1, category: 1, status: 1 }` for Nagar Palika & Department analytics.
  - `{ status: 1, nextEscalationAt: 1 }` for the automated escalation scheduler.
  - `{ status: 1, verificationDeadline: 1 }` for the 3-day verification timeout worker.
  - `{ hypeCount: -1, createdAt: -1 }` for Trending feed queries.
- `nagar_palikas`, `blocks`, `wards`, `jurisdictions`: `{ boundary: "2dsphere" }` for point-in-polygon routing (`$geoIntersects`).
- `hypes`: `{ issueId: 1, userId: 1 }` (`unique: true`).
- `private_identities`: `{ userId: 1 }` (`unique: true`), `{ mobileNumber: 1 }` (`unique: true`).
