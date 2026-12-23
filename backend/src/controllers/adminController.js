import { z } from 'zod';
import { CATEGORY_LABELS, ISSUE_CATEGORIES, ISSUE_STATUS, ROLES, SEVERITY } from '../config/constants.js';
import {
  AuditLog,
  Block,
  CitizenProfile,
  Department,
  DeviceIntegrityRecord,
  EscalationHistory,
  Issue,
  IssueStatusHistory,
  NagarPalika,
  PlatformSetting,
  PrivateIdentity,
  SocialMediaIntegration,
  User,
  VerificationRecord,
  Ward
} from '../models/index.js';
import { recordAuditLog } from '../services/auditService.js';
import { invalidateAuthCache } from '../middleware/auth.js';
import { runEscalationSweep, runVerificationExpirySweep } from '../services/escalationService.js';
import { checkMlServiceHealth } from '../services/mlClientService.js';
import { executeSocialPostPublish } from '../services/socialMediaService.js';
import { BadRequestError, NotFoundError } from '../utils/errors.js';
import { sanitizeIssue } from '../utils/sanitize.js';

export async function listNagarPalikas(_req, res) {
  const items = await NagarPalika.find({}).sort({ name: 1 }).lean();
  res.json({ success: true, data: items });
}

export async function createNagarPalika(req, res) {
  const schema = z.object({
    name: z.string().trim().min(2),
    code: z.string().trim().min(2),
    state: z.string().trim().min(2),
    district: z.string().trim().min(2),
    boundary: z.object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.any() }),
    centroid: z.object({ type: z.literal('Point').default('Point'), coordinates: z.array(z.number()).length(2) }),
    population: z.number().positive().optional(),
    areaSqKm: z.number().positive().optional(),
    officialSocialHandles: z.record(z.string()).optional()
  });
  const parsed = schema.parse(req.body);
  const created = await NagarPalika.create(parsed);
  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'NAGAR_PALIKA_CREATED',
    resourceType: 'NagarPalika',
    resourceId: created._id,
    req
  });
  res.status(201).json({ success: true, data: created });
}

export async function listBlocks(req, res) {
  const filter = {};
  if (req.query.nagarPalikaId) filter.nagarPalikaId = req.query.nagarPalikaId;
  if (req.user?.role === ROLES.AUTHORITY && req.user.authorityProfile?.nagarPalikaId) {
    filter.nagarPalikaId = req.user.authorityProfile.nagarPalikaId;
  }
  const items = await Block.find(filter).populate('nagarPalikaId', 'name code').sort({ name: 1 }).lean();
  res.json({ success: true, data: items });
}

export async function createBlock(req, res) {
  const schema = z.object({
    nagarPalikaId: z.string().min(10),
    name: z.string().trim().min(2),
    code: z.string().trim().min(2),
    boundary: z.object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.any() }),
    centroid: z.object({ type: z.literal('Point').default('Point'), coordinates: z.array(z.number()).length(2) }),
    population: z.number().positive().optional(),
    areaSqKm: z.number().positive().optional()
  });
  const parsed = schema.parse(req.body);
  const created = await Block.create(parsed);
  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'BLOCK_CREATED',
    resourceType: 'Block',
    resourceId: created._id,
    req
  });
  res.status(201).json({ success: true, data: created });
}

export async function listWards(req, res) {
  const filter = {};
  if (req.query.nagarPalikaId) filter.nagarPalikaId = req.query.nagarPalikaId;
  if (req.query.blockId) filter.blockId = req.query.blockId;
  if (req.user?.role === ROLES.AUTHORITY) {
    if (req.user.authorityProfile?.nagarPalikaId) filter.nagarPalikaId = req.user.authorityProfile.nagarPalikaId;
    if (req.user.authorityProfile?.blockId) filter.blockId = req.user.authorityProfile.blockId;
    if (req.user.authorityProfile?.wardId) filter._id = req.user.authorityProfile.wardId;
  }
  const items = await Ward.find(filter)
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .sort({ wardNumber: 1 })
    .lean();
  res.json({ success: true, data: items });
}

export async function createWard(req, res) {
  const schema = z.object({
    nagarPalikaId: z.string().min(10),
    blockId: z.string().min(10),
    wardNumber: z.number().int().positive(),
    name: z.string().trim().min(2),
    code: z.string().trim().min(2),
    boundary: z.object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.any() }),
    centroid: z.object({ type: z.literal('Point').default('Point'), coordinates: z.array(z.number()).length(2) }),
    population: z.number().positive().optional(),
    areaSqKm: z.number().positive().optional()
  });
  const parsed = schema.parse(req.body);
  const created = await Ward.create(parsed);
  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'WARD_CREATED',
    resourceType: 'Ward',
    resourceId: created._id,
    req
  });
  res.status(201).json({ success: true, data: created });
}

export async function listDepartments(_req, res) {
  const items = await Department.find({}).sort({ name: 1 }).lean();
  res.json({ success: true, data: items });
}

export async function createDepartment(req, res) {
  const hierarchyStepSchema = z.object({
    stepOrder: z.number().int().min(1),
    roleLevel: z.enum(['WARD_AUTHORITY', 'BLOCK_AUTHORITY', 'DEPARTMENT_HEAD', 'NAGAR_PALIKA_HEAD', 'SUPER_ADMIN']),
    label: z.string().trim().min(2).max(100),
    escalateAfterHours: z.number().positive()
  });
  const schema = z.object({
    name: z.string().trim().min(2),
    code: z.string().trim().min(2),
    description: z.string().optional(),
    handledCategories: z.array(z.enum(ISSUE_CATEGORIES)).default([]),
    slaHours: z.number().int().positive().default(48),
    escalationHierarchy: z.array(hierarchyStepSchema).optional(),
    severitySlaOverrides: z.record(z.any()).optional().nullable(),
    officialSocialHandles: z.record(z.string()).optional()
  });
  const parsed = schema.parse(req.body);
  const created = await Department.create(parsed);
  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'DEPARTMENT_CREATED',
    resourceType: 'Department',
    resourceId: created._id,
    req
  });
  res.status(201).json({ success: true, data: created });
}

export async function updateDepartment(req, res) {
  const hierarchyStepSchema = z.object({
    stepOrder: z.number().int().min(1),
    roleLevel: z.enum(['WARD_AUTHORITY', 'BLOCK_AUTHORITY', 'DEPARTMENT_HEAD', 'NAGAR_PALIKA_HEAD', 'SUPER_ADMIN']),
    label: z.string().trim().min(2).max(100),
    escalateAfterHours: z.number().positive()
  });
  const schema = z.object({
    name: z.string().trim().min(2).optional(),
    handledCategories: z.array(z.enum(ISSUE_CATEGORIES)).optional(),
    slaHours: z.number().positive().optional(),
    escalationHierarchy: z.array(hierarchyStepSchema).optional(),
    severitySlaOverrides: z.record(z.any()).optional().nullable(),
    officialSocialHandles: z.record(z.string()).optional(),
    isActive: z.boolean().optional()
  });
  const parsed = schema.parse(req.body);
  const updated = await Department.findByIdAndUpdate(req.params.id, { $set: parsed }, { new: true });
  if (!updated) throw new NotFoundError('Department not found');

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'DEPARTMENT_UPDATED',
    resourceType: 'Department',
    resourceId: updated._id,
    metadata: parsed,
    req
  });
  res.json({ success: true, data: updated });
}

export async function listCitizensForSuperAdmin(req, res) {
  const { status, page = '1', limit = '25' } = req.query;
  const query = { role: ROLES.CITIZEN };
  if (status) query.status = status;

  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));

  const [users, total] = await Promise.all([
    User.find(query)
      .select('_id role isVerified status lastLoginAt createdAt')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    User.countDocuments(query)
  ]);

  const profiles = await CitizenProfile.find({ userId: { $in: users.map((u) => u._id) } })
    .populate('defaultWardId', 'name')
    .lean();
  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));

  res.json({
    success: true,
    data: {
      items: users.map((u) => {
        const p = profileMap.get(String(u._id));
        return {
          userId: String(u._id),
          publicHandle: p?.publicDisplayName || 'JanVaani User',
          isVerified: u.isVerified,
          status: u.status,
          ward: p?.defaultWardId?.name || 'Unassigned',
          stats: p?.stats || { totalReports: 0, solvedReports: 0, hypesGiven: 0 },
          createdAt: u.createdAt,
          lastLoginAt: u.lastLoginAt
        };
      }),
      pagination: { page: pageNum, limit: limitNum, total }
    }
  });
}

/**
 * Restricted Super Admin endpoint to inspect actual citizen PrivateIdentity.
 * Always writes an immutable AuditLog entry.
 */
export async function revealCitizenPrivateIdentity(req, res) {
  const reason = String(req.query.reason || req.body?.reason || '').trim();
  if (reason.length < 5) {
    throw new BadRequestError('A documented administrative reason (min 5 chars) is required to access citizen identity');
  }

  const identity = await PrivateIdentity.findOne({ userId: req.params.id });
  if (!identity) throw new NotFoundError('Private identity record not found');

  identity.identityAccessCount = (identity.identityAccessCount || 0) + 1;
  identity.lastAccessedAt = new Date();
  await identity.save();

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'ACCESS_PRIVATE_IDENTITY',
    resourceType: 'PrivateIdentity',
    resourceId: identity._id,
    targetUserId: identity.userId,
    reason,
    req
  });

  res.json({
    success: true,
    data: {
      userId: String(identity.userId),
      fullName: identity.fullName,
      mobileNumber: identity.mobileNumber,
      email: identity.email,
      verifiedChannel: identity.verifiedChannel,
      verifiedAt: identity.verifiedAt,
      identityAccessCount: identity.identityAccessCount
    }
  });
}

export async function updateCitizenStatus(req, res) {
  const schema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'LOCKED']), reason: z.string().min(3) });
  const parsed = schema.parse(req.body);

  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: ROLES.CITIZEN },
    { status: parsed.status },
    { new: true }
  );
  if (!user) throw new NotFoundError('Citizen user not found');
  await invalidateAuthCache(user._id);

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'CITIZEN_STATUS_UPDATED',
    resourceType: 'User',
    resourceId: user._id,
    targetUserId: user._id,
    reason: parsed.reason,
    metadata: { status: parsed.status },
    req
  });

  res.json({ success: true, data: { userId: String(user._id), status: user.status } });
}

export async function listEscalations(req, res) {
  const items = await EscalationHistory.find({})
    .populate({
      path: 'issueId',
      select: 'issueCode title category severity status escalationLevel wardId blockId nagarPalikaId',
      populate: [
        { path: 'wardId', select: 'name' },
        { path: 'nagarPalikaId', select: 'name' }
      ]
    })
    .populate('toAuthorityId', 'fullName designation authorityLevel')
    .sort({ escalatedAt: -1 })
    .limit(100)
    .lean();

  res.json({ success: true, data: items });
}

export async function listDisputes(req, res) {
  const disputedIssues = await Issue.find({
    $or: [{ isDisputed: true }, { status: ISSUE_STATUS.VERIFICATION_EXPIRED }, { status: ISSUE_STATUS.REJECTED_REOPENED }]
  })
    .populate('wardId', 'name')
    .populate('nagarPalikaId', 'name')
    .populate('assignedAuthorityId', 'fullName designation authorityLevel')
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();

  const verifications = await VerificationRecord.find({
    issueId: { $in: disputedIssues.map((i) => i._id) },
    decision: { $in: ['REJECTED', 'EXPIRED'] }
  })
    .sort({ createdAt: -1 })
    .lean();

  const vMap = new Map();
  for (const v of verifications) {
    if (!vMap.has(String(v.issueId))) vMap.set(String(v.issueId), v);
  }

  res.json({
    success: true,
    data: disputedIssues.map((iss) => ({
      issue: sanitizeIssue(iss, { includeAuthorityContext: true }),
      latestVerification: vMap.get(String(iss._id)) || null
    }))
  });
}

export async function resolveDisputeByAdmin(req, res) {
  const schema = z.object({
    action: z.enum(['CONFIRM_SOLVED', 'REOPEN_FOR_ACTION']),
    notes: z.string().trim().min(5).max(800)
  });
  const parsed = schema.parse(req.body);

  const issue = await Issue.findById(req.params.id);
  if (!issue) throw new NotFoundError('Issue not found');

  const now = new Date();
  const previousStatus = issue.status;

  if (parsed.action === 'CONFIRM_SOLVED') {
    issue.status = ISSUE_STATUS.SOLVED;
    issue.resolvedAt = now;
    issue.isDisputed = false;
    issue.nextEscalationAt = null;
    issue.latestPublicUpdate = `Administrative review closed dispute: ${parsed.notes}`;
  } else {
    issue.status = ISSUE_STATUS.IN_PROGRESS;
    issue.isDisputed = false;
    issue.nextEscalationAt = new Date(now.getTime() + 48 * 3600 * 1000);
    issue.latestPublicUpdate = `Administrative review returned issue to authority: ${parsed.notes}`;
  }
  await issue.save();

  await VerificationRecord.updateMany(
    { issueId: issue._id, reviewedByAdminId: null },
    { adminReviewNotes: parsed.notes, reviewedByAdminId: req.user._id }
  );

  await IssueStatusHistory.create({
    issueId: issue._id,
    previousStatus,
    newStatus: issue.status,
    changedByUserId: req.user._id,
    changedByRole: ROLES.SUPER_ADMIN,
    changedByLabel: 'Super Admin Review',
    publicNote: parsed.notes,
    timestamp: now
  });

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'DISPUTE_ADMIN_REVIEWED',
    resourceType: 'Issue',
    resourceId: issue._id,
    reason: parsed.notes,
    metadata: { action: parsed.action, newStatus: issue.status },
    req
  });

  res.json({ success: true, data: sanitizeIssue(issue, { includeAuthorityContext: true }) });
}

export async function listAuditLogs(req, res) {
  const { action, page = '1', limit = '40' } = req.query;
  const query = action ? { action } : {};
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 40));

  const [items, total] = await Promise.all([
    AuditLog.find(query).sort({ createdAt: -1 }).skip((pageNum - 1) * limitNum).limit(limitNum).lean(),
    AuditLog.countDocuments(query)
  ]);

  res.json({ success: true, data: { items, pagination: { page: pageNum, limit: limitNum, total } } });
}

export async function listIntegrityFlags(_req, res) {
  const items = await DeviceIntegrityRecord.find({
    policyAction: { $in: ['FLAG_FOR_REVIEW', 'REJECT'] }
  })
    .populate('issueId', 'issueCode title status')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({ success: true, data: items });
}

export async function listSocialPosts(req, res) {
  const filter = {};
  if (req.query.platform) filter.platform = req.query.platform;
  if (req.query.status) filter.status = req.query.status;

  const items = await SocialMediaIntegration.find(filter)
    .populate('issueId', 'issueCode title category severity status escalationLevel')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({ success: true, data: items });
}

export async function approveAndPublishSocialPost(req, res) {
  const post = await SocialMediaIntegration.findById(req.params.id);
  if (!post) throw new NotFoundError('Social media integration record not found');

  if (req.body?.caption) {
    post.caption = String(req.body.caption).slice(0, 2100);
  }

  const updated = await executeSocialPostPublish(post, req.user._id);

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'SOCIAL_POST_PUBLISH_ATTEMPTED',
    resourceType: 'SocialMediaIntegration',
    resourceId: post._id,
    metadata: { platform: post.platform, status: updated.status },
    req
  });

  res.json({ success: true, data: updated });
}

export async function markSocialPostManualPublished(req, res) {
  const schema = z.object({
    externalPostUrl: z.string().url(),
    externalPostId: z.string().optional()
  });
  const parsed = schema.parse(req.body);

  const post = await SocialMediaIntegration.findById(req.params.id);
  if (!post) throw new NotFoundError('Social media record not found');

  post.status = 'PUBLISHED';
  post.approvedBy = req.user._id;
  post.approvedAt = post.approvedAt || new Date();
  post.publishedAt = new Date();
  post.manualPublishedReference = parsed.externalPostUrl;
  post.externalPostUrl = parsed.externalPostUrl;
  post.externalPostId = parsed.externalPostId || 'manual';
  post.errorMessage = null;
  await post.save();

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'SOCIAL_POST_MANUALLY_PUBLISHED',
    resourceType: 'SocialMediaIntegration',
    resourceId: post._id,
    metadata: { externalPostUrl: parsed.externalPostUrl },
    req
  });

  res.json({ success: true, data: post });
}

export async function getPlatformSettings(_req, res) {
  let settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  if (!settings) {
    settings = await PlatformSetting.create({
      key: 'GLOBAL',
      enabledCategories: ISSUE_CATEGORIES.map((code) => ({
        code,
        label: CATEGORY_LABELS[code] || code,
        defaultSeverity: SEVERITY.MEDIUM,
        slaHours: 72,
        isActive: true
      }))
    });
  }
  res.json({ success: true, data: settings });
}

export async function updatePlatformSettings(req, res) {
  const sevWindow = z.object({
    responseHours: z.number().positive(),
    resolutionHours: z.number().positive()
  });
  const schema = z.object({
    enabledCategories: z.array(z.any()).optional(),
    severitySlas: z
      .object({
        CRITICAL: sevWindow,
        HIGH: sevWindow,
        MEDIUM: sevWindow,
        LOW: sevWindow
      })
      .partial()
      .optional(),
    slaReminderRatio: z.number().min(0.1).max(0.99).optional(),
    strikePolicy: z
      .object({
        maxStrikes: z.number().int().min(1).max(10).optional(),
        secondStrikeCooldownHours: z.number().min(0).optional()
      })
      .optional(),
    defaultEscalationHierarchy: z.array(z.any()).optional(),
    escalationHours: z
      .object({
        day3: z.number().positive(),
        day5: z.number().positive(),
        day7: z.number().positive(),
        day9: z.number().positive(),
        reopenFastTrack: z.number().positive()
      })
      .optional(),
    verificationWindowHours: z.number().positive().optional(),
    integrityPolicy: z.enum(['REJECT', 'FLAG_FOR_REVIEW', 'ALLOW_WITH_WARNING']).optional(),
    maxResolutionDistanceMeters: z.number().positive().optional(),
    socialAutoPublishDay9: z.boolean().optional()
  });

  const parsed = schema.parse(req.body);
  const updated = await PlatformSetting.findOneAndUpdate(
    { key: 'GLOBAL' },
    { ...parsed, updatedBy: req.user._id },
    { upsert: true, new: true }
  );

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'PLATFORM_SETTINGS_UPDATED',
    resourceType: 'PlatformSetting',
    resourceId: updated._id,
    metadata: parsed,
    req
  });

  res.json({ success: true, data: updated });
}

export async function getMlMonitoring(_req, res) {
  const [health, analyzedCount, needsReviewCount, duplicateCount] = await Promise.all([
    checkMlServiceHealth(),
    Issue.countDocuments({ 'aiAnalysis.modelName': { $ne: null } }),
    Issue.countDocuments({ 'aiAnalysis.needsReview': true }),
    Issue.countDocuments({ duplicateReportCount: { $gt: 1 } })
  ]);

  res.json({
    success: true,
    data: {
      health,
      metrics: {
        analyzedIssues: analyzedCount,
        flaggedNeedsReview: needsReviewCount,
        duplicateMatchesMergedOrLinked: duplicateCount
      }
    }
  });
}

export async function triggerSlaSweep(req, res) {
  const [escalatedCount, expiredCount] = await Promise.all([
    runEscalationSweep(),
    runVerificationExpirySweep()
  ]);

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'MANUAL_SLA_SWEEP_TRIGGERED',
    resourceType: 'System',
    metadata: { escalatedCount, expiredCount },
    req
  });

  res.json({ success: true, data: { escalatedCount, expiredCount } });
}
