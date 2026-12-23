import { z } from 'zod';
import { AUTHORITY_LEVELS, NOTIFICATION_TYPES, ROLES } from '../config/constants.js';
import {
  AppealRequest,
  AuthorityProfile,
  Department,
  Issue,
  IssueStatusHistory,
  ModerationCase,
  PlatformSetting,
  StrikeRecord,
  User,
  Ward
} from '../models/index.js';
import { recordAuditLog } from '../services/auditService.js';
import { computeIssueSlaDeadlines } from '../services/escalationService.js';
import {
  reinstateUserByAdmin,
  removeStrikeByAdmin,
  reviewAppealByAdmin,
  reviewModerationCase,
  submitAppealByCitizen
} from '../services/moderationService.js';
import { createNotification } from '../services/notificationService.js';
import { BadRequestError, NotFoundError } from '../utils/errors.js';
import { sanitizeIssue } from '../utils/sanitize.js';

/**
 * Citizen endpoints: inspect own moderation/strike/suspension state and file appeals.
 */
export async function getMyModerationStatus(req, res) {
  const [user, strikes, appeals, flaggedIssues] = await Promise.all([
    User.findById(req.user._id)
      .select('status activeStrikeCount totalConfirmedViolations restrictedUntil suspensionReason suspendedAt')
      .lean(),
    StrikeRecord.find({ userId: req.user._id })
      .populate('issueId', 'issueCode title category')
      .sort({ createdAt: -1 })
      .lean(),
    AppealRequest.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .lean(),
    ModerationCase.find({ reporterUserId: req.user._id })
      .populate('issueId', 'issueCode title status moderationStatus')
      .sort({ createdAt: -1 })
      .limit(25)
      .lean()
  ]);

  res.json({
    success: true,
    data: {
      accountStatus: user?.status || 'ACTIVE',
      activeStrikeCount: user?.activeStrikeCount || 0,
      maxStrikes: 3,
      totalConfirmedViolations: user?.totalConfirmedViolations || 0,
      restrictedUntil: user?.restrictedUntil || null,
      suspensionReason: user?.suspensionReason || '',
      suspendedAt: user?.suspendedAt || null,
      strikes: strikes.map((s) => ({
        id: String(s._id),
        strikeNumber: s.strikeNumber,
        reason: s.reason,
        status: s.status,
        issue: s.issueId ? { id: String(s.issueId._id), issueCode: s.issueId.issueCode, title: s.issueId.title } : null,
        removalReason: s.removalReason,
        createdAt: s.createdAt
      })),
      appeals: appeals.map((a) => ({
        id: String(a._id),
        type: a.type,
        reason: a.reason,
        status: a.status,
        decisionNote: a.decisionNote,
        createdAt: a.createdAt,
        reviewedAt: a.reviewedAt
      })),
      flaggedCases: flaggedIssues.map((c) => ({
        id: String(c._id),
        status: c.status,
        isHeldFromPublic: c.isHeldFromPublic,
        reasons: c.reasons,
        issue: c.issueId
          ? { id: String(c.issueId._id), issueCode: c.issueId.issueCode, title: c.issueId.title }
          : null,
        decisionNotes: c.decisionNotes,
        createdAt: c.createdAt
      }))
    }
  });
}

export async function createCitizenAppeal(req, res) {
  const schema = z.object({
    type: z.enum(['STRIKE_APPEAL', 'SUSPENSION_APPEAL', 'FLAG_APPEAL']),
    reason: z.string().trim().min(10).max(1500),
    evidenceNote: z.string().trim().max(1000).optional(),
    strikeRecordId: z.string().optional().nullable(),
    moderationCaseId: z.string().optional().nullable()
  });
  const parsed = schema.parse(req.body);

  const appeal = await submitAppealByCitizen({
    userId: req.user._id,
    ...parsed
  });

  res.status(201).json({ success: true, data: appeal });
}

/**
 * Super Admin Moderation Dashboard endpoints (never exposed to Authority accounts).
 */
export async function listModerationCases(req, res) {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.severity) filter.severity = req.query.severity;

  const cases = await ModerationCase.find(filter)
    .populate({
      path: 'issueId',
      select: 'issueCode title description category severity status location addressText primaryPhotoUrl evidenceSource routingStatus createdAt',
      populate: [
        { path: 'wardId', select: 'name code' },
        { path: 'departmentId', select: 'name code' }
      ]
    })
    .populate('reporterUserId', 'status activeStrikeCount totalConfirmedViolations restrictedUntil')
    .sort({ status: 1, severity: -1, createdAt: -1 })
    .limit(100)
    .lean();

  res.json({
    success: true,
    data: cases.map((c) => ({
      id: String(c._id),
      status: c.status,
      severity: c.severity,
      triggerSource: c.triggerSource,
      isHeldFromPublic: c.isHeldFromPublic,
      reasons: c.reasons,
      aiConfidence: c.aiConfidence,
      relevanceScore: c.relevanceScore,
      categoryAlignmentScore: c.categoryAlignmentScore,
      predictedCategory: c.predictedCategory,
      selectedCategory: c.selectedCategory,
      evidenceSource: c.evidenceSource,
      imageUrls: c.imageUrls,
      duplicateMatches: c.duplicateMatches,
      locationInconsistencies: c.locationInconsistencies,
      metadataSnapshot: c.metadataSnapshot,
      decisionNotes: c.decisionNotes,
      strikeNumberIssued: c.strikeNumberIssued,
      createdAt: c.createdAt,
      reviewedAt: c.reviewedAt,
      issue: c.issueId ? sanitizeIssue(c.issueId) : null,
      reporterSummary: c.reporterUserId
        ? {
            userId: String(c.reporterUserId._id),
            status: c.reporterUserId.status,
            activeStrikeCount: c.reporterUserId.activeStrikeCount || 0,
            totalConfirmedViolations: c.reporterUserId.totalConfirmedViolations || 0
          }
        : null
    }))
  });
}

export async function reviewModerationCaseAction(req, res) {
  const schema = z.object({
    decision: z.enum(['DISMISS', 'CONFIRM_VIOLATION']),
    notes: z.string().trim().min(5).max(800)
  });
  const parsed = schema.parse(req.body);

  const result = await reviewModerationCase({
    caseId: req.params.id,
    adminUserId: req.user._id,
    decision: parsed.decision,
    notes: parsed.notes,
    req
  });

  res.json({ success: true, data: result });
}

export async function listAllStrikes(req, res) {
  const filter = {};
  if (req.query.userId) filter.userId = req.query.userId;
  if (req.query.status) filter.status = req.query.status;

  const items = await StrikeRecord.find(filter)
    .populate('userId', 'status activeStrikeCount suspensionReason suspendedAt')
    .populate('issueId', 'issueCode title category')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({ success: true, data: items });
}

export async function removeStrikeAction(req, res) {
  const schema = z.object({ reason: z.string().trim().min(5).max(500) });
  const parsed = schema.parse(req.body);

  const result = await removeStrikeByAdmin({
    strikeId: req.params.id,
    adminUserId: req.user._id,
    reason: parsed.reason,
    req
  });

  res.json({ success: true, data: result });
}

export async function listAppealsForAdmin(req, res) {
  const filter = req.query.status ? { status: req.query.status } : {};
  const appeals = await AppealRequest.find(filter)
    .populate('userId', 'status activeStrikeCount suspensionReason')
    .populate('strikeRecordId')
    .populate('moderationCaseId')
    .sort({ status: 1, createdAt: -1 })
    .limit(100)
    .lean();

  res.json({ success: true, data: appeals });
}

export async function reviewAppealAction(req, res) {
  const schema = z.object({
    decision: z.enum(['APPROVE', 'REJECT']),
    decisionNote: z.string().trim().min(5).max(800)
  });
  const parsed = schema.parse(req.body);

  const updated = await reviewAppealByAdmin({
    appealId: req.params.id,
    adminUserId: req.user._id,
    decision: parsed.decision,
    decisionNote: parsed.decisionNote,
    req
  });

  res.json({ success: true, data: updated });
}

export async function reinstateCitizenAction(req, res) {
  const schema = z.object({
    reason: z.string().trim().min(5).max(500),
    clearAllStrikes: z.boolean().optional().default(false)
  });
  const parsed = schema.parse(req.body);

  const user = await reinstateUserByAdmin({
    userId: req.params.id,
    adminUserId: req.user._id,
    reason: parsed.reason,
    clearAllStrikes: parsed.clearAllStrikes,
    req
  });

  res.json({
    success: true,
    data: { userId: String(user._id), status: user.status, activeStrikeCount: user.activeStrikeCount }
  });
}

export async function listUnassignedIssues(_req, res) {
  const items = await Issue.find({
    routingStatus: { $in: ['NEEDS_ADMIN_REVIEW', 'BOUNDARY_DISAMBIGUATED'] },
    moderationStatus: { $nin: ['CONFIRMED_VIOLATION'] }
  })
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name code')
    .populate('departmentId', 'name code')
    .populate('assignedAuthorityId', 'fullName designation authorityLevel')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({
    success: true,
    data: items.map((iss) => sanitizeIssue(iss, { includeAuthorityContext: true }))
  });
}

export async function assignIssueJurisdictionByAdmin(req, res) {
  const schema = z.object({
    wardId: z.string().min(10),
    departmentId: z.string().min(10),
    authorityProfileId: z.string().optional().nullable(),
    notes: z.string().trim().max(500).optional()
  });
  const parsed = schema.parse(req.body);

  const [issue, ward, department] = await Promise.all([
    Issue.findById(req.params.id),
    Ward.findById(parsed.wardId).lean(),
    Department.findById(parsed.departmentId).lean()
  ]);

  if (!issue) throw new NotFoundError('Issue not found');
  if (!ward) throw new BadRequestError('Target Ward not found');
  if (!department) throw new BadRequestError('Target Department not found');

  let authority = null;
  if (parsed.authorityProfileId) {
    authority = await AuthorityProfile.findOne({ _id: parsed.authorityProfileId, isActive: true }).lean();
  }
  if (!authority) {
    authority = await AuthorityProfile.findOne({
      wardId: ward._id,
      isActive: true,
      isTemporarilyUnavailable: { $ne: true },
      authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY,
      $or: [{ departmentId: department._id }, { departmentId: null }]
    })
      .sort({ departmentId: -1, createdAt: 1 })
      .lean();
  }

  const now = new Date();
  const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  const slaWindows = computeIssueSlaDeadlines({
    severity: issue.severity,
    department,
    settings,
    now,
    reopenedCount: issue.reopenedCount || 0
  });

  issue.nagarPalikaId = ward.nagarPalikaId;
  issue.blockId = ward.blockId;
  issue.wardId = ward._id;
  issue.departmentId = department._id;
  issue.assignedAuthorityId = authority ? authority._id : null;
  issue.routingMethod = 'MANUAL_OVERRIDE';
  issue.routingStatus = 'ROUTED';
  issue.routingNotes = parsed.notes || `Manually assigned to ${ward.name} (${department.name}) by Super Admin.`;
  issue.responseDueAt = slaWindows.responseDueAt;
  issue.slaDueAt = slaWindows.slaDueAt;
  issue.nextEscalationAt = slaWindows.nextEscalationAt;
  issue.latestPublicUpdate = `Assigned to ${ward.name} — ${department.name} for action.`;
  await issue.save();

  await IssueStatusHistory.create({
    issueId: issue._id,
    previousStatus: issue.status,
    newStatus: issue.status,
    changedByUserId: req.user._id,
    changedByRole: ROLES.SUPER_ADMIN,
    changedByLabel: 'Super Admin Jurisdiction Review',
    publicNote: issue.routingNotes,
    timestamp: now
  });

  if (authority?.userId) {
    await createNotification({
      recipientUserId: authority.userId,
      type: NOTIFICATION_TYPES.ROUTING_ASSIGNED,
      title: `Issue Routed to You: ${issue.issueCode}`,
      body: `${issue.title} assigned to ${ward.name} (${department.name}).`,
      issueId: issue._id
    });
  }

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: ROLES.SUPER_ADMIN,
    action: 'ISSUE_JURISDICTION_MANUALLY_ASSIGNED',
    resourceType: 'Issue',
    resourceId: issue._id,
    reason: issue.routingNotes,
    metadata: { wardId: parsed.wardId, departmentId: parsed.departmentId, authorityId: authority?._id || null },
    req
  });

  const populated = await Issue.findById(issue._id)
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code')
    .populate('assignedAuthorityId', 'designation authorityLevel employeeCode')
    .lean();

  res.json({ success: true, data: sanitizeIssue(populated, { includeAuthorityContext: true }) });
}
