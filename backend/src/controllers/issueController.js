import mongoose from 'mongoose';
import { z } from 'zod';
import {
  AUTHORITY_LEVELS,
  ISSUE_CATEGORIES,
  ISSUE_STATUS,
  NOTIFICATION_TYPES,
  PUBLIC_REPORTER_NAME,
  ROLES,
  SEVERITY
} from '../config/constants.js';
import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import {
  AuthorityProfile,
  CitizenProfile,
  Comment,
  Department,
  EscalationHistory,
  Hype,
  Issue,
  IssueMedia,
  IssueStatusHistory,
  PlatformSetting,
  ResolutionSubmission,
  User,
  VerificationRecord
} from '../models/index.js';
import { canAuthorityAccessIssue } from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';
import { computeIssueSlaDeadlines } from '../services/escalationService.js';
import { verifyComplaintEvidence } from '../services/evidenceVerificationService.js';
import { evaluateAndRecordIntegrity } from '../services/integrityService.js';
import { analyzeReportWithML, verifyResolutionWithML } from '../services/mlClientService.js';
import { createModerationCaseForIssue } from '../services/moderationService.js';
import { createNotification, emitSocketEvent, notifyIssueParticipants } from '../services/notificationService.js';
import { routeIssueToJurisdiction } from '../services/routingService.js';
import { saveEvidenceMedia } from '../services/storageService.js';
import { ConflictError, BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { escapeRegex, generateIssueCode, haversineMeters } from '../utils/geo.js';
import { sanitizeComment, sanitizeIssue } from '../utils/sanitize.js';

function parseJsonField(raw, fallback = {}) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

const createIssueSchema = z.object({
  title: z.string().trim().min(5).max(140),
  description: z.string().trim().min(20).max(2000),
  category: z.enum(ISSUE_CATEGORIES),
  severity: z.enum(Object.values(SEVERITY)).default(SEVERITY.MEDIUM),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
  captureLat: z.coerce.number().min(-90).max(90).optional().nullable(),
  captureLng: z.coerce.number().min(-180).max(180).optional().nullable(),
  capturedAt: z.string().optional().nullable(),
  evidenceSource: z.enum(['LIVE_CAMERA', 'GALLERY', 'LIVE_WEBCAM']).optional(),
  accuracyMeters: z.coerce.number().min(0).optional(),
  addressText: z.string().trim().max(300).default(''),
  landmark: z.string().trim().max(160).default(''),
  reportAnonymously: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(true),
  confirmedNotDuplicate: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false)
});

export async function precheckIssueReport(req, res) {
  const deviceIntegrity = parseJsonField(req.body?.deviceIntegrity, {});
  const evidenceSourceRaw = String(req.body?.evidenceSource || deviceIntegrity?.captureSource || 'LIVE_CAMERA').toUpperCase();
  const evidenceSource = ['LIVE_CAMERA', 'GALLERY', 'LIVE_WEBCAM'].includes(evidenceSourceRaw)
    ? evidenceSourceRaw
    : 'LIVE_CAMERA';

  const rawLat = req.body?.lat ?? req.body?.captureLat;
  const rawLng = req.body?.lng ?? req.body?.captureLng;
  const lat = rawLat !== undefined && rawLat !== null && rawLat !== '' ? Number(rawLat) : null;
  const lng = rawLng !== undefined && rawLng !== null && rawLng !== '' ? Number(rawLng) : null;

  if (evidenceSource !== 'GALLERY' && (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng))) {
    throw new BadRequestError('Valid GPS coordinates (lat, lng) are required for AI precheck');
  }

  const captureLat = req.body?.captureLat !== undefined && req.body?.captureLat !== '' ? Number(req.body.captureLat) : lat;
  const captureLng = req.body?.captureLng !== undefined && req.body?.captureLng !== '' ? Number(req.body.captureLng) : lng;
  const capturedAt = req.body?.capturedAt || new Date().toISOString();
  const accuracyMeters = req.body?.accuracyMeters ? Number(req.body.accuracyMeters) : null;

  const integrity = await evaluateAndRecordIntegrity({
    userId: req.user._id,
    purpose: 'PRECHECK',
    captureLat,
    captureLng,
    submittedLat: lat,
    submittedLng: lng,
    capturedAt,
    accuracyMeters,
    deviceIntegrity: { ...deviceIntegrity, captureSource: evidenceSource }
  });

  if (!req.file) {
    throw new BadRequestError('Evidence photograph is required for AI analysis');
  }

  const selectedCategory = ISSUE_CATEGORIES.includes(req.body?.category) ? req.body.category : null;
  const [mlResult, routingPreview] = await Promise.all([
    analyzeReportWithML({
      fileBuffer: req.file.buffer,
      mimeType: req.file.mimetype,
      filename: req.file.originalname,
      lat: lat ?? 0,
      lng: lng ?? 0,
      selectedCategory
    }),
    routeIssueToJurisdiction({ lat, lng, category: selectedCategory || 'OTHER' })
  ]);

  const evidenceVerification = await verifyComplaintEvidence({
    reporterUserId: req.user._id,
    fileBuffer: req.file.buffer,
    selectedCategory: selectedCategory || 'OTHER',
    submittedLat: lat ?? 0,
    submittedLng: lng ?? 0,
    captureLat,
    captureLng,
    capturedAt,
    evidenceSource,
    integrityRecord: integrity,
    mlResult
  });

  res.json({
    success: true,
    data: {
      integrity: {
        recordId: String(integrity._id),
        policyAction: integrity.policyAction,
        riskScore: integrity.riskScore,
        riskReasons: integrity.riskReasons,
        captureDistanceMeters: integrity.captureDistanceMeters
      },
      mlAnalysis: {
        available: mlResult.available,
        modelName: mlResult.modelName,
        predictedCategory: mlResult.predictedCategory,
        confidence: mlResult.confidence,
        needsReview: mlResult.needsReview,
        relevanceScore: mlResult.relevanceAnalysis?.relevanceScore ?? null,
        categoryAlignmentScore: mlResult.relevanceAnalysis?.categoryAlignmentScore ?? null,
        likelyScreenshot: Boolean(mlResult.relevanceAnalysis?.likelyScreenshot),
        verificationStatus: mlResult.relevanceAnalysis?.verificationStatus || 'VERIFIED'
      },
      evidenceVerification: {
        evidenceSource,
        verificationDecision: evidenceVerification.verificationDecision,
        shouldHoldForModeration: evidenceVerification.shouldHoldForModeration,
        reasons: evidenceVerification.reasons,
        duplicateImageMatches: evidenceVerification.duplicateImageMatches,
        locationInconsistencies: evidenceVerification.locationInconsistencies
      },
      duplicateCheck: {
        isDuplicate: mlResult.isDuplicate,
        candidates: mlResult.duplicateCandidates
      },
      locationRouting: {
        routed: Boolean(routingPreview.wardId && !routingPreview.requiresAdminReview),
        routingMethod: routingPreview.routingMethod,
        routingStatus: routingPreview.routingStatus,
        requiresAdminReview: Boolean(routingPreview.requiresAdminReview),
        routingNotes: routingPreview.routingNotes || ''
      }
    }
  });
}

export async function createIssue(req, res) {
  const parsed = createIssueSchema.parse(req.body);
  const deviceIntegrity = parseJsonField(req.body?.deviceIntegrity, {});
  const evidenceSourceRaw = String(
    parsed.evidenceSource || deviceIntegrity?.captureSource || 'LIVE_CAMERA'
  ).toUpperCase();
  const evidenceSource = ['LIVE_CAMERA', 'GALLERY', 'LIVE_WEBCAM'].includes(evidenceSourceRaw)
    ? evidenceSourceRaw
    : 'LIVE_CAMERA';

  const uploadFiles = [
    ...(req.files?.photo || []),
    ...(req.files?.photos || []),
    ...(req.file ? [req.file] : [])
  ].slice(0, 4);
  const primaryFile = uploadFiles[0];

  if (!primaryFile) {
    throw new BadRequestError('Photographic evidence is mandatory to submit a civic report');
  }

  const hasSubmittedGps = parsed.lat !== null && parsed.lat !== undefined && parsed.lng !== null && parsed.lng !== undefined;
  if (evidenceSource !== 'GALLERY' && !hasSubmittedGps) {
    throw new BadRequestError('GPS coordinates are required for live camera reports');
  }

  const capturedAtValue = parsed.capturedAt || new Date().toISOString();
  const captureLatValue = parsed.captureLat ?? parsed.lat ?? null;
  const captureLngValue = parsed.captureLng ?? parsed.lng ?? null;

  const integrity = await evaluateAndRecordIntegrity({
    userId: req.user._id,
    purpose: 'REPORT_SUBMISSION',
    captureLat: captureLatValue,
    captureLng: captureLngValue,
    submittedLat: parsed.lat,
    submittedLng: parsed.lng,
    capturedAt: capturedAtValue,
    accuracyMeters: parsed.accuracyMeters ?? null,
    deviceIntegrity: { ...deviceIntegrity, captureSource: evidenceSource }
  });

  const [savedMediaList, mlResult, routing, settings] = await Promise.all([
    Promise.all(uploadFiles.map((file) => saveEvidenceMedia({ file, folder: 'issues' }))),
    analyzeReportWithML({
      fileBuffer: primaryFile.buffer,
      mimeType: primaryFile.mimetype,
      filename: primaryFile.originalname,
      lat: parsed.lat ?? 0,
      lng: parsed.lng ?? 0,
      selectedCategory: parsed.category
    }),
    routeIssueToJurisdiction({
      lat: parsed.lat,
      lng: parsed.lng,
      category: parsed.category
    }),
    PlatformSetting.findOne({ key: 'GLOBAL' }).lean()
  ]);

  const evidenceVerification = await verifyComplaintEvidence({
    reporterUserId: req.user._id,
    fileBuffer: primaryFile.buffer,
    selectedCategory: parsed.category,
    submittedLat: parsed.lat ?? 0,
    submittedLng: parsed.lng ?? 0,
    captureLat: captureLatValue,
    captureLng: captureLngValue,
    capturedAt: capturedAtValue,
    evidenceSource,
    integrityRecord: integrity,
    mlResult
  });

  const savedMedia = savedMediaList[0];
  const department = routing.departmentId
    ? await Department.findById(routing.departmentId).lean()
    : null;

  const now = new Date();
  const slaWindows = computeIssueSlaDeadlines({
    severity: parsed.severity,
    department,
    settings,
    now,
    reopenedCount: 0
  });

  const isHeld = evidenceVerification.shouldHoldForModeration;
  const moderationStatus = isHeld
    ? 'HELD_FOR_REVIEW'
    : evidenceVerification.needsSoftModerationQueue
      ? 'PENDING_MODERATION'
      : 'CLEAR';

  const latestUpdateMessage = isHeld
    ? 'Report held for verification due to flagged evidence. A moderator will review shortly.'
    : routing.requiresAdminReview
      ? 'Report submitted and queued for Super Admin jurisdiction assignment.'
      : 'Report verified and routed to assigned municipal authority.';

  const issueCode = generateIssueCode();
  const storedLng = hasSubmittedGps ? parsed.lng : 0;
  const storedLat = hasSubmittedGps ? parsed.lat : 0;

  const issue = await Issue.create({
    issueCode,
    reporterUserId: req.user._id,
    publicReporterName: PUBLIC_REPORTER_NAME,
    reportAnonymously: parsed.reportAnonymously,
    title: parsed.title,
    description: parsed.description,
    category: parsed.category,
    severity: parsed.severity,
    status: ISSUE_STATUS.REPORTED,
    location: { type: 'Point', coordinates: [storedLng, storedLat] },
    addressText: parsed.addressText,
    landmark: parsed.landmark,
    nagarPalikaId: routing.nagarPalikaId,
    blockId: routing.blockId,
    wardId: routing.wardId,
    departmentId: routing.departmentId,
    assignedAuthorityId: routing.assignedAuthorityId,
    routingMethod: routing.routingMethod,
    routingStatus: routing.routingStatus,
    routingNotes: routing.routingNotes,
    candidateWardIds: routing.candidateWardIds || [],
    evidenceSource,
    perceptualHash: evidenceVerification.perceptualHash,
    moderationStatus,
    moderationReason: evidenceVerification.reasons.join(', '),
    primaryPhotoUrl: savedMedia.url,
    imageEmbedding: Array.isArray(mlResult.embedding) ? mlResult.embedding : undefined,
    aiAnalysis: {
      predictedCategory: mlResult.predictedCategory,
      confidence: mlResult.confidence,
      needsReview: mlResult.needsReview,
      modelName: mlResult.modelName,
      duplicateCheckedAt: now,
      relevanceScore: evidenceVerification.relevanceScore,
      categoryAlignmentScore: evidenceVerification.categoryAlignmentScore,
      likelyScreenshot: evidenceVerification.likelyScreenshot,
      verificationDecision: evidenceVerification.verificationDecision,
      verificationReasons: evidenceVerification.reasons,
      duplicateImageMatches: evidenceVerification.duplicateImageMatches,
      locationInconsistencies: evidenceVerification.locationInconsistencies
    },
    escalationLevel: 0,
    responseDueAt: isHeld ? null : slaWindows.responseDueAt,
    slaDueAt: isHeld ? null : slaWindows.slaDueAt,
    nextEscalationAt: isHeld ? null : slaWindows.nextEscalationAt,
    integrityFlag: isHeld || integrity.policyAction === 'FLAG_FOR_REVIEW' ? 'FLAGGED' : 'VERIFIED',
    latestPublicUpdate: latestUpdateMessage
  });

  const createdMediaDocs = await Promise.all(
    savedMediaList.map((m, idx) =>
      IssueMedia.create({
        issueId: issue._id,
        uploadedByUserId: req.user._id,
        mediaType: 'REPORT_EVIDENCE',
        evidenceSource,
        url: m.url,
        storageKey: m.storageKey,
        originalUrl: m.url,
        originalStorageKey: m.storageKey,
        mimeType: m.mimeType,
        sizeBytes: m.sizeBytes,
        sha256: m.sha256,
        perceptualHash: idx === 0 ? evidenceVerification.perceptualHash : null,
        exifMetadata: idx === 0 ? evidenceVerification.exifMetadata : {},
        mlVerification: idx === 0 ? { verificationDecision: evidenceVerification.verificationDecision, reasons: evidenceVerification.reasons } : {},
        capturedAt: new Date(capturedAtValue),
        captureLocation: { type: 'Point', coordinates: [captureLngValue ?? 0, captureLatValue ?? 0] },
        accuracyMeters: parsed.accuracyMeters ?? null,
        embedding: idx === 0 && Array.isArray(mlResult.embedding) ? mlResult.embedding : undefined,
        integrityRecordId: integrity._id
      })
    )
  );
  const mediaDoc = createdMediaDocs[0];

  issue.primaryMediaId = mediaDoc._id;
  await issue.save();

  integrity.issueId = issue._id;
  await integrity.save();

  const mediaUrls = createdMediaDocs.map((m) => m.url);

  await Promise.all([
    IssueStatusHistory.create({
      issueId: issue._id,
      previousStatus: null,
      newStatus: ISSUE_STATUS.REPORTED,
      changedByUserId: req.user._id,
      changedByRole: req.user.role,
      changedByLabel: PUBLIC_REPORTER_NAME,
      publicNote: `Issue ${issueCode} submitted with ${evidenceSource === 'GALLERY' ? 'gallery' : 'live camera'} evidence.`,
      timestamp: now
    }),
    CitizenProfile.findOneAndUpdate(
      { userId: req.user._id },
      { $inc: { 'stats.totalReports': 1 } }
    )
  ]);

  // Create moderation case when evidence is flagged or uncertain (never punishes automatically)
  if (evidenceVerification.shouldHoldForModeration || evidenceVerification.needsSoftModerationQueue) {
    await createModerationCaseForIssue({
      issue,
      evidenceVerification,
      mediaUrls,
      userId: req.user._id
    });
  }

  // Strictly route notifications: held complaints wait for moderator clearance; unrouted complaints notify Super Admin
  if (!isHeld) {
    if (routing.requiresAdminReview || !routing.assignedAuthorityUserId) {
      const superAdmins = await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean();
      await Promise.all(
        superAdmins.map((sa) =>
          createNotification({
            recipientUserId: sa._id,
            type: NOTIFICATION_TYPES.ADMIN_REVIEW_REQUIRED,
            title: `Jurisdiction Review Required: ${issueCode}`,
            body: `${issue.title} could not be auto-assigned (${routing.routingNotes || 'unassigned area'}).`,
            issueId: issue._id,
            metadata: { routingStatus: routing.routingStatus }
          })
        )
      );
    } else {
      await createNotification({
        recipientUserId: routing.assignedAuthorityUserId,
        type: NOTIFICATION_TYPES.ISSUE_CREATED,
        title: `New Issue Assigned: ${issueCode}`,
        body: `${issue.title} (${issue.severity}) reported in your assigned zone.`,
        issueId: issue._id,
        metadata: { wardId: String(routing.wardId), departmentId: String(routing.departmentId) }
      });
    }

    emitSocketEvent(
      [
        routing.wardId ? `jurisdiction:ward:${String(routing.wardId)}` : null,
        routing.blockId ? `jurisdiction:block:${String(routing.blockId)}` : null,
        routing.nagarPalikaId ? `jurisdiction:np:${String(routing.nagarPalikaId)}` : null,
        'jurisdiction:super_admin'
      ],
      'issue:created',
      {
        issueId: String(issue._id),
        issueCode: issue.issueCode,
        category: issue.category,
        severity: issue.severity,
        routingStatus: routing.routingStatus
      }
    );
  }

  const redis = getRedis();
  const keys = await redis.keys('cache:feed:*');
  if (keys.length) await redis.del(...keys);

  const populated = await Issue.findById(issue._id)
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code')
    .lean();

  res.status(201).json({
    success: true,
    message: isHeld
      ? 'Civic report submitted and held for evidence moderation review'
      : 'Civic issue reported successfully',
    data: {
      issue: sanitizeIssue(populated, {
        viewerUserId: req.user._id,
        mediaUrls
      }),
      evidenceVerification: {
        verificationDecision: evidenceVerification.verificationDecision,
        moderationStatus,
        reasons: evidenceVerification.reasons,
        duplicateImageMatches: evidenceVerification.duplicateImageMatches,
        locationInconsistencies: evidenceVerification.locationInconsistencies
      },
      routing: {
        routingMethod: routing.routingMethod,
        routingStatus: routing.routingStatus,
        requiresAdminReview: routing.requiresAdminReview,
        routingNotes: routing.routingNotes
      },
      duplicateWarning:
        !parsed.confirmedNotDuplicate && mlResult.isDuplicate ? mlResult.duplicateCandidates : []
    }
  });
}

export async function getCommunityFeed(req, res) {
  const {
    sort = 'trending',
    category,
    status,
    severity,
    search,
    lat,
    lng,
    radiusM = '10000',
    page = '1',
    limit = '20'
  } = req.query;

  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const filter = {
    moderationStatus: { $nin: ['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'] }
  };
  if (category && ISSUE_CATEGORIES.includes(category)) filter.category = category;
  if (status && Object.values(ISSUE_STATUS).includes(status)) filter.status = status;
  if (severity && Object.values(SEVERITY).includes(severity)) filter.severity = severity;
  if (search && String(search).trim()) {
    const q = escapeRegex(String(search));
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: 'i' } },
        { addressText: { $regex: q, $options: 'i' } },
        { landmark: { $regex: q, $options: 'i' } },
        { issueCode: { $regex: q, $options: 'i' } }
      ];
    }
  }

  const userLat = lat !== undefined ? Number(lat) : null;
  const userLng = lng !== undefined ? Number(lng) : null;
  const hasGeo = userLat !== null && userLng !== null && !Number.isNaN(userLat) && !Number.isNaN(userLng);

  if (hasGeo && sort === 'nearby') {
    filter.location = {
      $nearSphere: {
        $geometry: { type: 'Point', coordinates: [userLng, userLat] },
        $maxDistance: Math.min(50000, Math.max(200, Number(radiusM) || 10000))
      }
    };
  }

  let sortSpec = { hypeCount: -1, commentCount: -1, createdAt: -1 };
  if (sort === 'recent' || sort === 'latest') sortSpec = { createdAt: -1 };
  if (sort === 'relevant') sortSpec = { escalationLevel: -1, hypeCount: -1, commentCount: -1, createdAt: -1 };
  if (sort === 'nearby' && hasGeo) sortSpec = undefined; // $nearSphere sorts by distance

  let query = Issue.find(filter)
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code');

  if (sortSpec) query = query.sort(sortSpec);

  const [issues, total] = await Promise.all([
    query.skip(skip).limit(limitNum).lean(),
    sort === 'nearby' && hasGeo
      ? Issue.countDocuments({
          ...filter,
          location: {
            $geoWithin: {
              $centerSphere: [[userLng, userLat], (Number(radiusM) || 10000) / 6378100]
            }
          }
        })
      : Issue.countDocuments(filter)
  ]);

  let hypedSet = new Set();
  let mediaByIssue = new Map();
  if (issues.length) {
    const issueIds = issues.map((i) => i._id);
    const [hypes, mediaDocs] = await Promise.all([
      req.user
        ? Hype.find({ userId: req.user._id, issueId: { $in: issueIds } }).select('issueId').lean()
        : Promise.resolve([]),
      IssueMedia.find({ issueId: { $in: issueIds }, mediaType: 'REPORT_EVIDENCE' })
        .sort({ createdAt: 1 })
        .select('issueId url')
        .lean()
    ]);
    hypedSet = new Set(hypes.map((h) => String(h.issueId)));
    for (const m of mediaDocs) {
      const k = String(m.issueId);
      if (!mediaByIssue.has(k)) mediaByIssue.set(k, []);
      mediaByIssue.get(k).push(m.url);
    }
  }

  // Also return community stats (reported, inProgress, resolved in last 30 days)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const [recentTotal, recentResolved, recentInProgress] = await Promise.all([
    Issue.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
    Issue.countDocuments({ createdAt: { $gte: thirtyDaysAgo }, status: ISSUE_STATUS.SOLVED }),
    Issue.countDocuments({
      createdAt: { $gte: thirtyDaysAgo },
      status: {
        $in: [
          ISSUE_STATUS.SEEN_BY_AUTHORITY,
          ISSUE_STATUS.IN_PROGRESS,
          ISSUE_STATUS.RESOLUTION_SUBMITTED,
          ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION
        ]
      }
    })
  ]);

  const items = issues.map((doc) => {
    const distanceMeters =
      hasGeo && doc.location?.coordinates
        ? haversineMeters(userLat, userLng, doc.location.coordinates[1], doc.location.coordinates[0])
        : null;
    return sanitizeIssue(doc, {
      viewerUserId: req.user?._id,
      isHypedByViewer: hypedSet.has(String(doc._id)),
      distanceMeters,
      mediaUrls: mediaByIssue.get(String(doc._id)) || []
    });
  });

  res.json({
    success: true,
    data: {
      items,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        hasMore: skip + items.length < total
      },
      communityStats: {
        windowDays: 30,
        reported: recentTotal,
        inProgress: recentInProgress,
        resolved: recentResolved
      }
    }
  });
}

/**
 * Progressive Map Bounding-Box Query:
 * Loads only issues inside the visible map viewport and performs zoom-adaptive clustering
 * so the mobile app never downloads all city issues simultaneously.
 */
export async function getProgressiveMapIssues(req, res) {
  const minLng = Number(req.query.minLng);
  const minLat = Number(req.query.minLat);
  const maxLng = Number(req.query.maxLng);
  const maxLat = Number(req.query.maxLat);
  const zoom = Number(req.query.zoom ?? 14);

  if (
    [minLng, minLat, maxLng, maxLat].some((v) => Number.isNaN(v)) ||
    minLng < -180 ||
    maxLng > 180 ||
    minLat < -90 ||
    maxLat > 90 ||
    minLng >= maxLng ||
    minLat >= maxLat ||
    maxLng - minLng > 180 ||
    maxLat - minLat > 90
  ) {
    throw new BadRequestError('Valid bounding box parameters (minLng < maxLng, minLat < maxLat) within regional bounds are required');
  }

  const filter = {
    moderationStatus: { $nin: ['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'] },
    location: {
      $geoWithin: {
        $box: [
          [minLng, minLat],
          [maxLng, maxLat]
        ]
      }
    }
  };

  if (req.query.category && ISSUE_CATEGORIES.includes(req.query.category)) {
    filter.category = req.query.category;
  }
  if (req.query.severity && Object.values(SEVERITY).includes(req.query.severity)) {
    filter.severity = req.query.severity;
  }
  if (req.query.status && Object.values(ISSUE_STATUS).includes(req.query.status)) {
    filter.status = req.query.status;
  }
  if (req.query.search && String(req.query.search).trim()) {
    const q = escapeRegex(String(req.query.search));
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: 'i' } },
        { addressText: { $regex: q, $options: 'i' } },
        { landmark: { $regex: q, $options: 'i' } }
      ];
    }
  }

  const issues = await Issue.find(filter)
    .select('issueCode title category severity status location addressText hypeCount primaryPhotoUrl createdAt wardId')
    .populate('wardId', 'name')
    .limit(350)
    .lean();

  const markerSeverityColors = {
    CRITICAL: '#EF4444',
    HIGH: '#FD8549',
    MEDIUM: '#FFC123',
    LOW: '#10B981'
  };

  // Zoom < 14 -> cluster markers into spatial buckets; Zoom >= 14 -> individual pins
  if (zoom < 14 && issues.length > 15) {
    const gridPrecision = zoom < 11 ? 2 : 3;
    const buckets = new Map();
    const severityOrder = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

    for (const iss of issues) {
      const [lng, lat] = iss.location.coordinates;
      const key = `${lat.toFixed(gridPrecision)}:${lng.toFixed(gridPrecision)}`;
      const existing = buckets.get(key) || {
        type: 'cluster',
        clusterId: key,
        latSum: 0,
        lngSum: 0,
        count: 0,
        highestSeverity: 'LOW',
        sampleIssue: null
      };
      existing.latSum += lat;
      existing.lngSum += lng;
      existing.count += 1;
      if ((severityOrder[iss.severity] || 1) >= (severityOrder[existing.highestSeverity] || 1)) {
        existing.highestSeverity = iss.severity;
        existing.sampleIssue = {
          id: String(iss._id),
          issueCode: iss.issueCode,
          title: iss.title,
          category: iss.category,
          severity: iss.severity,
          status: iss.status,
          addressText: iss.addressText,
          hypeCount: iss.hypeCount
        };
      }
      buckets.set(key, existing);
    }

    const clusters = Array.from(buckets.values()).map((b) => ({
      type: b.count === 1 ? 'marker' : 'cluster',
      clusterId: b.clusterId,
      id: b.count === 1 ? b.sampleIssue.id : b.clusterId,
      count: b.count,
      lat: b.latSum / b.count,
      lng: b.lngSum / b.count,
      severity: b.highestSeverity,
      color: markerSeverityColors[b.highestSeverity] || '#10B981',
      preview: b.sampleIssue
    }));

    return res.json({
      success: true,
      data: {
        mode: 'clustered',
        zoom,
        totalInBounds: issues.length,
        items: clusters
      }
    });
  }

  const markers = issues.map((iss) => ({
    type: 'marker',
    id: String(iss._id),
    issueCode: iss.issueCode,
    title: iss.title,
    category: iss.category,
    severity: iss.severity,
    status: iss.status,
    color: markerSeverityColors[iss.severity] || '#10B981',
    lat: iss.location.coordinates[1],
    lng: iss.location.coordinates[0],
    addressText: iss.addressText,
    wardName: iss.wardId?.name || '',
    hypeCount: iss.hypeCount || 0,
    primaryPhotoUrl: iss.primaryPhotoUrl || '',
    createdAt: iss.createdAt
  }));

  return res.json({
    success: true,
    data: {
      mode: 'markers',
      zoom,
      totalInBounds: markers.length,
      items: markers
    }
  });
}

export async function getMyIssues(req, res) {
  const { bucket } = req.query; // PENDING | IN_PROGRESS | ESCALATED | RESOLVED

  const allMine = await Issue.find({ reporterUserId: req.user._id })
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code')
    .sort({ createdAt: -1 })
    .lean();

  const buckets = {
    PENDING: allMine.filter((i) =>
      [ISSUE_STATUS.REPORTED, ISSUE_STATUS.REJECTED_REOPENED, ISSUE_STATUS.VERIFICATION_EXPIRED].includes(i.status)
    ),
    IN_PROGRESS: allMine.filter((i) =>
      [
        ISSUE_STATUS.SEEN_BY_AUTHORITY,
        ISSUE_STATUS.IN_PROGRESS,
        ISSUE_STATUS.RESOLUTION_SUBMITTED,
        ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION
      ].includes(i.status)
    ),
    ESCALATED: allMine.filter((i) => i.status === ISSUE_STATUS.ESCALATED),
    RESOLVED: allMine.filter((i) => i.status === ISSUE_STATUS.SOLVED)
  };

  const selected = bucket && buckets[bucket] ? buckets[bucket] : allMine;

  res.json({
    success: true,
    data: {
      summary: {
        totalReports: allMine.length,
        openReports: allMine.length - buckets.RESOLVED.length,
        resolvedReports: buckets.RESOLVED.length,
        counts: {
          PENDING: buckets.PENDING.length,
          IN_PROGRESS: buckets.IN_PROGRESS.length,
          ESCALATED: buckets.ESCALATED.length,
          RESOLVED: buckets.RESOLVED.length
        }
      },
      items: selected.map((doc) => sanitizeIssue(doc, { viewerUserId: req.user._id }))
    }
  });
}

export async function getIssueById(req, res) {
  const issue = await Issue.findById(req.params.id)
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code')
    .populate('assignedAuthorityId', 'designation authorityLevel employeeCode')
    .lean();

  if (!issue) {
    throw new NotFoundError('Issue not found');
  }

  const isOwner = req.user && String(issue.reporterUserId) === String(req.user._id);
  const isSuperAdmin = req.user?.role === ROLES.SUPER_ADMIN;
  if (['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'].includes(issue.moderationStatus) && !isOwner && !isSuperAdmin) {
    throw new ForbiddenError('Complaint is currently held under administrative moderation');
  }

  if (req.user?.role === ROLES.AUTHORITY && !canAuthorityAccessIssue(req.user, issue)) {
    throw new ForbiddenError('Issue is outside your assigned administrative jurisdiction');
  }

  const [timeline, escalations, resolutions, verifications, comments, hype, reportMedia] = await Promise.all([
    IssueStatusHistory.find({ issueId: issue._id }).sort({ timestamp: -1 }).lean(),
    EscalationHistory.find({ issueId: issue._id }).sort({ escalatedAt: -1 }).lean(),
    ResolutionSubmission.find({ issueId: issue._id }).sort({ createdAt: -1 }).lean(),
    VerificationRecord.find({ issueId: issue._id }).sort({ createdAt: -1 }).lean(),
    Comment.find({ issueId: issue._id }).sort({ createdAt: 1 }).limit(100).lean(),
    req.user ? Hype.findOne({ issueId: issue._id, userId: req.user._id }).lean() : null,
    IssueMedia.find({ issueId: issue._id, mediaType: 'REPORT_EVIDENCE' }).sort({ createdAt: 1 }).select('url').lean()
  ]);

  res.json({
    success: true,
    data: {
      issue: sanitizeIssue(issue, {
        viewerUserId: req.user?._id,
        isHypedByViewer: Boolean(hype),
        includeAuthorityContext: req.user?.role === ROLES.SUPER_ADMIN || req.user?.role === ROLES.AUTHORITY,
        mediaUrls: reportMedia.map((m) => m.url)
      }),
      timeline: timeline.map((t) => ({
        id: String(t._id),
        previousStatus: t.previousStatus,
        newStatus: t.newStatus,
        changedByRole: t.changedByRole,
        changedByLabel: t.changedByLabel,
        publicNote: t.publicNote,
        timestamp: t.timestamp
      })),
      escalations,
      resolutions,
      verifications,
      comments: comments.map((c) => sanitizeComment(c, req.user?._id))
    }
  });
}

export async function addHype(req, res) {
  const issue = await Issue.findById(req.params.id);
  if (!issue) throw new NotFoundError('Issue not found');

  let created = false;
  try {
    await Hype.create({ issueId: issue._id, userId: req.user._id });
    created = true;
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  if (!created) {
    const fresh = await Issue.findById(issue._id).select('hypeCount').lean();
    return res.json({
      success: true,
      data: { hyped: true, hypeCount: fresh?.hypeCount ?? issue.hypeCount }
    });
  }

  const updated = await Issue.findByIdAndUpdate(
    issue._id,
    { $inc: { hypeCount: 1 } },
    { new: true }
  );

  await CitizenProfile.findOneAndUpdate(
    { userId: req.user._id },
    { $inc: { 'stats.hypesGiven': 1 } }
  );

  if ([5, 10, 25, 50, 100].includes(updated.hypeCount)) {
    await createNotification({
      recipientUserId: updated.reporterUserId,
      type: NOTIFICATION_TYPES.HYPE_MILESTONE,
      title: `Your report reached ${updated.hypeCount} Hypes!`,
      body: `Neighbors are supporting "${updated.title}" (${updated.issueCode}).`,
      issueId: updated._id
    });
  }

  emitSocketEvent(`issue:${String(issue._id)}`, 'issue:hyped', {
    issueId: String(issue._id),
    hypeCount: updated.hypeCount
  });

  return res.json({
    success: true,
    data: { hyped: true, hypeCount: updated.hypeCount }
  });
}

export async function removeHype(req, res) {
  const issue = await Issue.findById(req.params.id);
  if (!issue) throw new NotFoundError('Issue not found');

  const deleted = await Hype.findOneAndDelete({ issueId: issue._id, userId: req.user._id });
  let hypeCount = issue.hypeCount;
  if (deleted) {
    const updated = await Issue.findOneAndUpdate(
      { _id: issue._id, hypeCount: { $gt: 0 } },
      { $inc: { hypeCount: -1 } },
      { new: true }
    );
    hypeCount = updated ? updated.hypeCount : 0;
  }

  emitSocketEvent(`issue:${String(issue._id)}`, 'issue:hyped', {
    issueId: String(issue._id),
    hypeCount
  });

  res.json({
    success: true,
    data: { hyped: false, hypeCount }
  });
}

export async function addComment(req, res) {
  const schema = z.object({
    body: z.string().trim().min(1).max(1000),
    parentCommentId: z.string().optional().nullable()
  });
  const parsed = schema.parse(req.body);

  const issue = await Issue.findById(req.params.id);
  if (!issue) throw new NotFoundError('Issue not found');

  if (req.user.role === ROLES.AUTHORITY && !canAuthorityAccessIssue(req.user, issue)) {
    throw new ForbiddenError('Cannot comment on issues outside your jurisdiction');
  }

  let parentComment = null;
  if (parsed.parentCommentId) {
    parentComment = await Comment.findOne({ _id: parsed.parentCommentId, issueId: issue._id }).lean();
    if (!parentComment) throw new NotFoundError('Parent comment not found');
  }

  const authorDisplayName =
    req.user.role === ROLES.CITIZEN
      ? PUBLIC_REPORTER_NAME
      : req.user.role === ROLES.SUPER_ADMIN
        ? 'Platform Administrator'
        : req.user.authorityProfile?.designation || 'Municipal Authority';

  const comment = await Comment.create({
    issueId: issue._id,
    authorUserId: req.user._id,
    authorRole: req.user.role,
    authorDisplayName,
    parentCommentId: parentComment ? parentComment._id : null,
    body: parsed.body
  });

  await Issue.findByIdAndUpdate(issue._id, { $inc: { commentCount: 1 } });

  if (parentComment && String(parentComment.authorUserId) !== String(req.user._id)) {
    await createNotification({
      recipientUserId: parentComment.authorUserId,
      type: NOTIFICATION_TYPES.COMMENT_REPLY,
      title: `New reply on ${issue.issueCode}`,
      body: `${authorDisplayName} replied to your comment on "${issue.title}".`,
      issueId: issue._id
    });
  } else if (String(issue.reporterUserId) !== String(req.user._id)) {
    await createNotification({
      recipientUserId: issue.reporterUserId,
      type: NOTIFICATION_TYPES.ISSUE_COMMENT,
      title: `New comment on ${issue.issueCode}`,
      body: `${authorDisplayName} commented on "${issue.title}".`,
      issueId: issue._id
    });
  }

  const sanitized = sanitizeComment(comment, req.user._id);
  emitSocketEvent(`issue:${String(issue._id)}`, 'issue:commented', {
    issueId: String(issue._id),
    comment: sanitized
  });

  res.status(201).json({ success: true, data: sanitized });
}

export async function editComment(req, res) {
  const schema = z.object({ body: z.string().trim().min(1).max(1000) });
  const parsed = schema.parse(req.body);

  const comment = await Comment.findById(req.params.commentId);
  if (!comment || comment.isDeleted) throw new NotFoundError('Comment not found');

  if (String(comment.authorUserId) !== String(req.user._id)) {
    throw new ForbiddenError('You can only edit your own comments');
  }

  comment.body = parsed.body;
  comment.isEdited = true;
  comment.editedAt = new Date();
  await comment.save();

  res.json({ success: true, data: sanitizeComment(comment, req.user._id) });
}

export async function deleteComment(req, res) {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment || comment.isDeleted) throw new NotFoundError('Comment not found');

  if (String(comment.authorUserId) !== String(req.user._id) && req.user.role !== ROLES.SUPER_ADMIN) {
    throw new ForbiddenError('You can only delete your own comments');
  }

  comment.isDeleted = true;
  comment.body = '[Comment deleted by user]';
  await comment.save();

  await Issue.findOneAndUpdate(
    { _id: comment.issueId, commentCount: { $gt: 0 } },
    { $inc: { commentCount: -1 } }
  );

  res.json({ success: true, message: 'Comment deleted' });
}

export async function recordShare(req, res) {
  const issue = await Issue.findByIdAndUpdate(
    req.params.id,
    { $inc: { shareCount: 1 } },
    { new: true }
  ).lean();
  if (!issue) throw new NotFoundError('Issue not found');

  res.json({
    success: true,
    data: {
      shareCount: issue.shareCount,
      shareUrl: `${env.publicApiBaseUrl.replace(/\/$/, '')}/issues/${String(issue._id)}`,
      shareText: `[JanVaani ${issue.issueCode}] ${issue.title} — ${issue.addressText || 'Civic Issue Report'}`
    }
  });
}

export async function updateIssueStatusByAuthority(req, res) {
  const schema = z.object({
    status: z.enum([ISSUE_STATUS.SEEN_BY_AUTHORITY, ISSUE_STATUS.IN_PROGRESS]),
    publicNote: z.string().trim().min(3).max(500),
    internalNote: z.string().trim().max(500).optional(),
    slaDueAt: z.string().optional()
  });
  const parsed = schema.parse(req.body);

  const issue = await Issue.findById(req.params.id);
  if (!issue) throw new NotFoundError('Issue not found');

  if (!canAuthorityAccessIssue(req.user, issue)) {
    throw new ForbiddenError('You cannot modify issues outside your jurisdiction');
  }

  if (issue.status === ISSUE_STATUS.SOLVED) {
    throw new BadRequestError('Solved issues cannot be moved back without citizen dispute');
  }

  const previousStatus = issue.status;
  const now = new Date();
  issue.status = parsed.status;
  issue.lastAuthorityActionAt = now;
  if (!issue.firstResponseAt) {
    issue.firstResponseAt = now;
  }
  issue.slaReminderSentAt = null;
  issue.latestPublicUpdate = parsed.publicNote;

  if (parsed.slaDueAt) {
    const dt = new Date(parsed.slaDueAt);
    if (!Number.isNaN(dt.getTime())) issue.slaDueAt = dt;
  }

  // Moving to IN_PROGRESS satisfies initial response SLA; advance next escalation check cleanly
  if (parsed.status === ISSUE_STATUS.IN_PROGRESS && issue.escalationLevel === 0) {
    const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
    const day5Hrs = settings?.escalationHours?.day5 || env.escalationDay5Hours;
    const day5At = new Date(new Date(issue.createdAt).getTime() + day5Hrs * 3600 * 1000);
    if (day5At > now) issue.nextEscalationAt = day5At;
  }

  await issue.save();

  const label =
    req.user.role === ROLES.SUPER_ADMIN
      ? 'Super Admin'
      : req.user.authorityProfile?.designation || 'Authority';

  await IssueStatusHistory.create({
    issueId: issue._id,
    previousStatus,
    newStatus: parsed.status,
    changedByUserId: req.user._id,
    changedByRole: req.user.role,
    changedByLabel: label,
    publicNote: parsed.publicNote,
    internalNote: parsed.internalNote || null,
    timestamp: now
  });

  await notifyIssueParticipants({
    issue,
    type: parsed.status === ISSUE_STATUS.SEEN_BY_AUTHORITY ? NOTIFICATION_TYPES.ISSUE_SEEN : NOTIFICATION_TYPES.STATUS_CHANGED,
    title: `Update on ${issue.issueCode}: ${parsed.status.replace(/_/g, ' ')}`,
    body: parsed.publicNote
  });

  emitSocketEvent(`issue:${String(issue._id)}`, 'issue:status_updated', {
    issueId: String(issue._id),
    status: issue.status,
    latestPublicUpdate: issue.latestPublicUpdate
  });

  res.json({
    success: true,
    data: sanitizeIssue(issue, { viewerUserId: req.user._id, includeAuthorityContext: true })
  });
}

export async function submitResolutionEvidence(req, res) {
  const schema = z.object({
    description: z.string().trim().min(10).max(1500),
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    capturedAt: z.string().min(10),
    accuracyMeters: z.coerce.number().min(0).optional()
  });
  const parsed = schema.parse(req.body);
  const deviceIntegrity = parseJsonField(req.body?.deviceIntegrity, {});

  if (!req.file) {
    throw new BadRequestError('A fresh live camera photograph of the completed resolution is mandatory');
  }

  const issue = await Issue.findById(req.params.id).select('+imageEmbedding');
  if (!issue) throw new NotFoundError('Issue not found');

  if (!canAuthorityAccessIssue(req.user, issue)) {
    throw new ForbiddenError('Cannot submit resolution for an issue outside your jurisdiction');
  }

  const [issueLng, issueLat] = issue.location.coordinates;
  const distanceFromIssueMeters = haversineMeters(parsed.lat, parsed.lng, issueLat, issueLng);

  const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  const maxDist = settings?.maxResolutionDistanceMeters || env.maxResolutionDistanceM;
  const withinTolerance = distanceFromIssueMeters <= maxDist;

  if (!withinTolerance) {
    throw new BadRequestError(
      `Resolution photo was captured ${Math.round(distanceFromIssueMeters)}m away from the reported site (allowed tolerance: ${maxDist}m). Capture evidence on-site.`
    );
  }

  const integrity = await evaluateAndRecordIntegrity({
    userId: req.user._id,
    issueId: issue._id,
    purpose: 'RESOLUTION_SUBMISSION',
    captureLat: parsed.lat,
    captureLng: parsed.lng,
    submittedLat: issueLat,
    submittedLng: issueLng,
    capturedAt: parsed.capturedAt,
    accuracyMeters: parsed.accuracyMeters ?? null,
    deviceIntegrity
  });

  const [savedMedia, mlVerification] = await Promise.all([
    saveEvidenceMedia({ file: req.file, folder: 'resolutions' }),
    verifyResolutionWithML({
      resolutionBuffer: req.file.buffer,
      mimeType: req.file.mimetype,
      originalEmbedding: issue.imageEmbedding,
      originalCategory: issue.category
    })
  ]);

  const mediaDoc = await IssueMedia.create({
    issueId: issue._id,
    uploadedByUserId: req.user._id,
    mediaType: 'RESOLUTION_EVIDENCE',
    url: savedMedia.url,
    storageKey: savedMedia.storageKey,
    mimeType: savedMedia.mimeType,
    sizeBytes: savedMedia.sizeBytes,
    sha256: savedMedia.sha256,
    capturedAt: new Date(parsed.capturedAt),
    captureLocation: { type: 'Point', coordinates: [parsed.lng, parsed.lat] },
    accuracyMeters: parsed.accuracyMeters ?? null,
    integrityRecordId: integrity._id
  });

  const authProfile = req.user.authorityProfile;
  const authorityProfileId =
    authProfile?._id || issue.assignedAuthorityId || new mongoose.Types.ObjectId();

  const resolutionSub = await ResolutionSubmission.create({
    issueId: issue._id,
    authorityUserId: req.user._id,
    authorityProfileId,
    authorityLevel: authProfile?.authorityLevel || AUTHORITY_LEVELS.WARD_AUTHORITY,
    mediaId: mediaDoc._id,
    photoUrl: savedMedia.url,
    description: parsed.description,
    captureLocation: { type: 'Point', coordinates: [parsed.lng, parsed.lat] },
    capturedAt: new Date(parsed.capturedAt),
    distanceFromIssueMeters: Math.round(distanceFromIssueMeters * 10) / 10,
    withinTolerance,
    mlVerification
  });

  const now = new Date();
  const verificationWindowHrs = settings?.verificationWindowHours || env.verificationWindowHours;
  const verificationDeadline = new Date(now.getTime() + verificationWindowHrs * 3600 * 1000);

  await VerificationRecord.create({
    issueId: issue._id,
    resolutionSubmissionId: resolutionSub._id,
    citizenUserId: issue.reporterUserId,
    decision: 'PENDING',
    expiresAt: verificationDeadline
  });

  const previousStatus = issue.status;
  // Record RESOLUTION_SUBMITTED transition, then enter PENDING_CITIZEN_VERIFICATION
  await IssueStatusHistory.create({
    issueId: issue._id,
    previousStatus,
    newStatus: ISSUE_STATUS.RESOLUTION_SUBMITTED,
    changedByUserId: req.user._id,
    changedByRole: req.user.role,
    changedByLabel: authProfile?.designation || 'Authority',
    publicNote: `Resolution evidence submitted (${Math.round(distanceFromIssueMeters)}m from site).`,
    timestamp: now
  });

  issue.status = ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION;
  issue.verificationDeadline = verificationDeadline;
  issue.nextEscalationAt = null; // Paused while awaiting citizen verification
  issue.lastAuthorityActionAt = now;
  issue.latestPublicUpdate = 'Resolution submitted with live evidence. Awaiting citizen verification (3-day window).';
  await issue.save();

  await IssueStatusHistory.create({
    issueId: issue._id,
    previousStatus: ISSUE_STATUS.RESOLUTION_SUBMITTED,
    newStatus: ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION,
    changedByRole: 'SYSTEM',
    changedByLabel: 'Verification Workflow',
    publicNote: `Verification requested from citizen. Deadline: ${verificationDeadline.toISOString()}.`,
    timestamp: new Date(now.getTime() + 1)
  });

  await createNotification({
    recipientUserId: issue.reporterUserId,
    type: NOTIFICATION_TYPES.VERIFICATION_REQUIRED,
    title: `Verify resolution for ${issue.issueCode}`,
    body: `Authority submitted repair evidence for "${issue.title}". Please accept or reject within 3 days.`,
    issueId: issue._id
  });

  await notifyIssueParticipants({
    issue,
    type: NOTIFICATION_TYPES.RESOLUTION_SUBMITTED,
    title: `Resolution submitted on ${issue.issueCode}`,
    body: parsed.description,
    includeReporter: false
  });

  res.status(201).json({
    success: true,
    message: 'Resolution evidence submitted. Citizen has 3 days to verify.',
    data: {
      issue: sanitizeIssue(issue, { includeAuthorityContext: true }),
      resolutionSubmission: resolutionSub,
      verificationDeadline
    }
  });
}

export async function verifyResolutionByCitizen(req, res) {
  const schema = z.object({
    decision: z.enum(['ACCEPT', 'REJECT']),
    rejectionReason: z.string().trim().max(1000).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    capturedAt: z.string().optional(),
    accuracyMeters: z.coerce.number().min(0).optional()
  });
  const parsed = schema.parse(req.body);
  const deviceIntegrity = parseJsonField(req.body?.deviceIntegrity, {});

  const issue = await Issue.findById(req.params.id);
  if (!issue) throw new NotFoundError('Issue not found');

  if (String(issue.reporterUserId) !== String(req.user._id)) {
    throw new ForbiddenError('Only the original reporting citizen can verify or reject resolution');
  }

  if (issue.status !== ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION) {
    throw new BadRequestError(`Issue is currently ${issue.status} and is not awaiting citizen verification`);
  }

  const verification = await VerificationRecord.findOne({
    issueId: issue._id,
    decision: 'PENDING'
  }).sort({ createdAt: -1 });

  if (!verification) {
    throw new NotFoundError('Pending verification record not found');
  }

  const now = new Date();
  const previousStatus = issue.status;

  if (parsed.decision === 'ACCEPT') {
    const claimed = await VerificationRecord.findOneAndUpdate(
      { _id: verification._id, decision: 'PENDING' },
      { $set: { decision: 'ACCEPTED', decidedAt: now } },
      { new: true }
    );
    if (!claimed) {
      throw new ConflictError('Verification decision has already been recorded');
    }

    const updatedIssue = await Issue.findOneAndUpdate(
      { _id: issue._id, status: ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION },
      {
        $set: {
          status: ISSUE_STATUS.SOLVED,
          resolvedAt: now,
          verificationDeadline: null,
          nextEscalationAt: null,
          isDisputed: false,
          latestPublicUpdate: 'Citizen confirmed the issue is resolved. Ticket closed.'
        }
      },
      { new: true }
    );
    if (!updatedIssue) {
      throw new ConflictError('Issue verification state was updated concurrently');
    }

    await Promise.all([
      IssueStatusHistory.create({
        issueId: issue._id,
        previousStatus,
        newStatus: ISSUE_STATUS.SOLVED,
        changedByUserId: req.user._id,
        changedByRole: ROLES.CITIZEN,
        changedByLabel: PUBLIC_REPORTER_NAME,
        publicNote: 'Citizen accepted resolution evidence and closed issue.',
        timestamp: now
      }),
      CitizenProfile.findOneAndUpdate(
        { userId: req.user._id },
        { $inc: { 'stats.solvedReports': 1 } }
      )
    ]);

    await notifyIssueParticipants({
      issue: updatedIssue,
      type: NOTIFICATION_TYPES.RESOLUTION_ACCEPTED,
      title: `Issue ${updatedIssue.issueCode} Solved!`,
      body: `The resolution for "${updatedIssue.title}" was verified and accepted.`,
      includeReporter: false
    });

    return res.json({
      success: true,
      message: 'Resolution accepted. Issue marked as SOLVED.',
      data: sanitizeIssue(updatedIssue, { viewerUserId: req.user._id })
    });
  }

  // REJECT requires live camera evidence & location verification
  if (!req.file || parsed.lat === undefined || parsed.lng === undefined || !parsed.capturedAt) {
    throw new BadRequestError(
      'Rejecting a resolution requires fresh live camera photographic evidence, GPS coordinates, and capture timestamp at the site.'
    );
  }

  const [issueLng, issueLat] = issue.location.coordinates;
  const rejectionDistance = haversineMeters(parsed.lat, parsed.lng, issueLat, issueLng);

  const integrity = await evaluateAndRecordIntegrity({
    userId: req.user._id,
    issueId: issue._id,
    purpose: 'REJECTION_EVIDENCE',
    captureLat: parsed.lat,
    captureLng: parsed.lng,
    submittedLat: issueLat,
    submittedLng: issueLng,
    capturedAt: parsed.capturedAt,
    accuracyMeters: parsed.accuracyMeters ?? null,
    deviceIntegrity
  });

  const savedMedia = await saveEvidenceMedia({ file: req.file, folder: 'rejections' });
  const rejectionReason = parsed.rejectionReason || 'Problem still exists at location.';

  // Atomically lock PENDING verification record so concurrent reject calls cannot double-reopen
  const claimedReject = await VerificationRecord.findOneAndUpdate(
    { _id: verification._id, decision: 'PENDING' },
    {
      $set: {
        decision: 'REJECTED',
        decidedAt: now,
        rejectionPhotoUrl: savedMedia.url,
        rejectionReason,
        rejectionDistanceMeters: Math.round(rejectionDistance * 10) / 10
      }
    },
    { new: true }
  );
  if (!claimedReject) {
    throw new ConflictError('Verification decision has already been recorded');
  }

  const mediaDoc = await IssueMedia.create({
    issueId: issue._id,
    uploadedByUserId: req.user._id,
    mediaType: 'REJECTION_EVIDENCE',
    url: savedMedia.url,
    storageKey: savedMedia.storageKey,
    mimeType: savedMedia.mimeType,
    sizeBytes: savedMedia.sizeBytes,
    sha256: savedMedia.sha256,
    capturedAt: new Date(parsed.capturedAt),
    captureLocation: { type: 'Point', coordinates: [parsed.lng, parsed.lat] },
    accuracyMeters: parsed.accuracyMeters ?? null,
    integrityRecordId: integrity._id
  });

  claimedReject.rejectionMediaId = mediaDoc._id;
  await claimedReject.save();

  const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  const fastTrackHrs = settings?.escalationHours?.reopenFastTrack || env.reopenFastTrackHours;

  issue.status = ISSUE_STATUS.REJECTED_REOPENED;
  issue.isDisputed = true;
  issue.reopenedCount = (issue.reopenedCount || 0) + 1;
  issue.verificationDeadline = null;
  issue.lastAuthorityActionAt = now;
  issue.slaReminderSentAt = null;
  issue.slaBreachedAt = null;
  issue.nextEscalationAt = new Date(now.getTime() + fastTrackHrs * 3600 * 1000);
  issue.latestPublicUpdate = `Citizen rejected resolution with new evidence (${rejectionReason}). Flagged for dispute review.`;
  await issue.save();

  await IssueStatusHistory.create({
    issueId: issue._id,
    previousStatus,
    newStatus: ISSUE_STATUS.REJECTED_REOPENED,
    changedByUserId: req.user._id,
    changedByRole: ROLES.CITIZEN,
    changedByLabel: PUBLIC_REPORTER_NAME,
    publicNote: `Resolution rejected by citizen: ${rejectionReason}`,
    timestamp: now
  });

  // Notify ALL hierarchy tiers immediately: Ward, Block, Nagar Palika Head, and Super Admin
  const [wardAuths, blockAuths, npHeads, superAdmins] = await Promise.all([
    issue.wardId
      ? AuthorityProfile.find({ wardId: issue.wardId, authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY, isActive: true })
          .select('userId')
          .lean()
      : [],
    issue.blockId
      ? AuthorityProfile.find({ blockId: issue.blockId, authorityLevel: AUTHORITY_LEVELS.BLOCK_AUTHORITY, isActive: true })
          .select('userId')
          .lean()
      : [],
    issue.nagarPalikaId
      ? AuthorityProfile.find({
          nagarPalikaId: issue.nagarPalikaId,
          authorityLevel: AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD,
          isActive: true
        })
          .select('userId')
          .lean()
      : [],
    User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean()
  ]);

  const alertRecipients = new Set([
    ...wardAuths.map((a) => String(a.userId)),
    ...blockAuths.map((a) => String(a.userId)),
    ...npHeads.map((a) => String(a.userId)),
    ...superAdmins.map((u) => String(u._id))
  ]);

  await Promise.all(
    Array.from(alertRecipients).map((uid) =>
      createNotification({
        recipientUserId: uid,
        type: NOTIFICATION_TYPES.RESOLUTION_REJECTED,
        title: `DISPUTE: Resolution Rejected for ${issue.issueCode}`,
        body: `Citizen uploaded fresh evidence rejecting repair on "${issue.title}": ${verification.rejectionReason}`,
        issueId: issue._id,
        metadata: { isDisputed: true, reopenedCount: issue.reopenedCount }
      })
    )
  );

  return res.json({
    success: true,
    message: 'Resolution rejected and flagged for immediate multi-tier review.',
    data: sanitizeIssue(issue, { viewerUserId: req.user._id })
  });
}
