import { ISSUE_STATUS, NOTIFICATION_TYPES, ROLES } from '../config/constants.js';
import { invalidateAuthCache } from '../middleware/auth.js';
import {
  AppealRequest,
  Issue,
  IssueStatusHistory,
  ModerationCase,
  PlatformSetting,
  StrikeRecord,
  User
} from '../models/index.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { recordAuditLog } from './auditService.js';
import { createNotification } from './notificationService.js';

async function getStrikePolicy() {
  const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  return {
    maxStrikes: settings?.strikePolicy?.maxStrikes || 3,
    secondStrikeCooldownHours: settings?.strikePolicy?.secondStrikeCooldownHours ?? 24
  };
}

/**
 * Queues a flagged or uncertain report for moderator verification WITHOUT assigning strikes automatically.
 */
export async function createModerationCaseForIssue({
  issue,
  evidenceVerification,
  mediaUrls = [],
  userId
}) {
  if (
    !evidenceVerification ||
    (!evidenceVerification.shouldHoldForModeration && !evidenceVerification.needsSoftModerationQueue)
  ) {
    return null;
  }

  const isHeld = Boolean(evidenceVerification.shouldHoldForModeration);
  const modCase = await ModerationCase.create({
    issueId: issue._id,
    reporterUserId: userId,
    triggerSource: evidenceVerification.triggerSource || 'AI_RELEVANCE',
    severity: evidenceVerification.moderationSeverity || 'MEDIUM',
    status: 'PENDING_REVIEW',
    isHeldFromPublic: isHeld,
    reasons: evidenceVerification.reasons || [],
    aiConfidence: evidenceVerification.aiConfidence,
    relevanceScore: evidenceVerification.relevanceScore,
    categoryAlignmentScore: evidenceVerification.categoryAlignmentScore,
    predictedCategory: evidenceVerification.predictedCategory,
    selectedCategory: evidenceVerification.selectedCategory,
    evidenceSource: evidenceVerification.evidenceSource || 'LIVE_CAMERA',
    imageUrls: mediaUrls,
    duplicateMatches: evidenceVerification.duplicateImageMatches || [],
    locationInconsistencies: evidenceVerification.locationInconsistencies || [],
    metadataSnapshot: {
      likelyScreenshot: Boolean(evidenceVerification.likelyScreenshot),
      exifMetadata: evidenceVerification.exifMetadata || {}
    }
  });

  if (isHeld) {
    await createNotification({
      recipientUserId: userId,
      type: NOTIFICATION_TYPES.ISSUE_FLAGGED,
      title: `Report ${issue.issueCode} held for verification`,
      body: `Your submission was flagged (${(evidenceVerification.reasons || []).slice(0, 2).join(', ') || 'evidence check'}) and is queued for moderator review. No strike is issued unless a violation is confirmed.`,
      issueId: issue._id,
      metadata: { moderationCaseId: String(modCase._id), isHeld: true }
    });
  }

  const superAdmins = await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean();
  await Promise.all(
    superAdmins.map((sa) =>
      createNotification({
        recipientUserId: sa._id,
        type: NOTIFICATION_TYPES.ISSUE_FLAGGED,
        title: `Moderation Review Needed: ${issue.issueCode}`,
        body: `${isHeld ? 'Held suspicious complaint' : 'Uncertain evidence check'} flagged (${evidenceVerification.triggerSource || 'REVIEW'}).`,
        issueId: issue._id,
        metadata: { moderationCaseId: String(modCase._id), severity: modCase.severity }
      })
    )
  );

  return modCase;
}

/**
 * Super Admin verifies a ModerationCase: either dismisses false positives cleanly
 * or confirms a policy violation and advances the 3-strike policy.
 */
export async function reviewModerationCase({ caseId, adminUserId, decision, notes, req = null }) {
  const modCase = await ModerationCase.findById(caseId);
  if (!modCase) throw new NotFoundError('Moderation case not found');
  if (modCase.status === 'DISMISSED' || modCase.status === 'CONFIRMED_VIOLATION') {
    throw new ConflictError(`Moderation case is already ${modCase.status}`);
  }

  const issue = await Issue.findById(modCase.issueId);
  if (!issue) throw new NotFoundError('Associated issue not found');

  const now = new Date();
  modCase.reviewedBy = adminUserId;
  modCase.reviewedAt = now;
  modCase.decisionNotes = notes;

  if (decision === 'DISMISS') {
    modCase.status = 'DISMISSED';
    modCase.isHeldFromPublic = false;
    await modCase.save();

    issue.moderationStatus = 'DISMISSED';
    issue.moderationReason = notes;
    if (issue.latestPublicUpdate?.includes('held for verification')) {
      issue.latestPublicUpdate = 'Moderator verified complaint evidence and cleared report for civic action.';
    }
    await issue.save();

    await IssueStatusHistory.create({
      issueId: issue._id,
      previousStatus: issue.status,
      newStatus: issue.status,
      changedByUserId: adminUserId,
      changedByRole: ROLES.SUPER_ADMIN,
      changedByLabel: 'Super Admin Moderation',
      publicNote: `Moderation flag dismissed: ${notes}`,
      timestamp: now
    });

    await createNotification({
      recipientUserId: modCase.reporterUserId,
      type: NOTIFICATION_TYPES.MODERATION_COMPLETED,
      title: `Moderation cleared for ${issue.issueCode}`,
      body: `Your complaint review was cleared (${notes}). No strike was recorded.`,
      issueId: issue._id
    });

    // Notify assigned authority if issue was previously held from public/authority visibility
    if (issue.assignedAuthorityId) {
      const { AuthorityProfile } = await import('../models/index.js');
      const authProf = await AuthorityProfile.findById(issue.assignedAuthorityId).select('userId').lean();
      if (authProf?.userId) {
        await createNotification({
          recipientUserId: authProf.userId,
          type: NOTIFICATION_TYPES.ISSUE_CREATED,
          title: `New Issue Assigned: ${issue.issueCode}`,
          body: `${issue.title} (${issue.severity}) cleared moderation and requires attention.`,
          issueId: issue._id
        });
      }
    }

    await recordAuditLog({
      actorUserId: adminUserId,
      actorRole: ROLES.SUPER_ADMIN,
      action: 'MODERATION_CASE_DISMISSED',
      resourceType: 'ModerationCase',
      resourceId: modCase._id,
      targetUserId: modCase.reporterUserId,
      reason: notes,
      req
    });

    return { moderationCase: modCase, strike: null, userStatus: 'ACTIVE' };
  }

  // CONFIRM_VIOLATION -> Record strike (1 -> warn, 2 -> strong warn + cooldown, 3 -> auto-suspend)
  const policy = await getStrikePolicy();
  const citizen = await User.findById(modCase.reporterUserId);
  if (!citizen) throw new NotFoundError('Reporting citizen user not found');

  const nextStrikeNumber = (citizen.activeStrikeCount || 0) + 1;
  const strike = await StrikeRecord.create({
    userId: citizen._id,
    moderationCaseId: modCase._id,
    issueId: issue._id,
    strikeNumber: nextStrikeNumber,
    reason: notes,
    status: 'ACTIVE',
    issuedBy: adminUserId
  });

  modCase.status = 'CONFIRMED_VIOLATION';
  modCase.isHeldFromPublic = true;
  modCase.strikeNumberIssued = nextStrikeNumber;
  await modCase.save();

  issue.moderationStatus = 'CONFIRMED_VIOLATION';
  issue.moderationReason = notes;
  issue.nextEscalationAt = null;
  issue.latestPublicUpdate = `Complaint removed after moderator confirmed violation (${notes}).`;
  await issue.save();

  citizen.activeStrikeCount = nextStrikeNumber;
  citizen.totalConfirmedViolations = (citizen.totalConfirmedViolations || 0) + 1;

  if (nextStrikeNumber === 1) {
    await createNotification({
      recipientUserId: citizen._id,
      type: NOTIFICATION_TYPES.STRIKE_ISSUED,
      title: `Policy Warning — Strike 1 of ${policy.maxStrikes}`,
      body: `Confirmed violation on ${issue.issueCode}: ${notes}. Please submit genuine local civic evidence.`,
      issueId: issue._id,
      metadata: { strikeNumber: 1, strikeId: String(strike._id) }
    });
  } else if (nextStrikeNumber < policy.maxStrikes) {
    citizen.restrictedUntil = new Date(now.getTime() + policy.secondStrikeCooldownHours * 3600 * 1000);
    await createNotification({
      recipientUserId: citizen._id,
      type: NOTIFICATION_TYPES.STRIKE_ISSUED,
      title: `Final Warning — Strike ${nextStrikeNumber} of ${policy.maxStrikes}`,
      body: `Confirmed violation on ${issue.issueCode}: ${notes}. New submissions are temporarily restricted for ${policy.secondStrikeCooldownHours}h. Next violation will suspend your account.`,
      issueId: issue._id,
      metadata: { strikeNumber: nextStrikeNumber, strikeId: String(strike._id), restrictedUntil: citizen.restrictedUntil }
    });
  } else {
    citizen.status = 'SUSPENDED';
    citizen.suspendedAt = now;
    citizen.suspensionReason = `Automatic suspension after ${nextStrikeNumber} confirmed policy violations (latest: ${notes})`;
    await createNotification({
      recipientUserId: citizen._id,
      type: NOTIFICATION_TYPES.ACCOUNT_SUSPENDED,
      title: 'Account Suspended (3 Confirmed Violations)',
      body: `Your JanVaani account has been suspended (${notes}). Existing reports and verification tracking remain preserved; you may submit an appeal.`,
      issueId: issue._id,
      metadata: { strikeNumber: nextStrikeNumber, strikeId: String(strike._id) }
    });
  }

  await citizen.save();
  await invalidateAuthCache(citizen._id);

  await recordAuditLog({
    actorUserId: adminUserId,
    actorRole: ROLES.SUPER_ADMIN,
    action: nextStrikeNumber >= policy.maxStrikes ? 'USER_AUTO_SUSPENDED_BY_STRIKES' : 'MODERATION_VIOLATION_CONFIRMED',
    resourceType: 'StrikeRecord',
    resourceId: strike._id,
    targetUserId: citizen._id,
    reason: notes,
    metadata: { strikeNumber: nextStrikeNumber, userStatus: citizen.status },
    req
  });

  return { moderationCase: modCase, strike, userStatus: citizen.status };
}

export async function removeStrikeByAdmin({ strikeId, adminUserId, reason, req = null }) {
  const strike = await StrikeRecord.findById(strikeId);
  if (!strike) throw new NotFoundError('Strike record not found');
  if (strike.status === 'REMOVED') throw new ConflictError('Strike is already removed');

  const now = new Date();
  strike.status = 'REMOVED';
  strike.removedBy = adminUserId;
  strike.removalReason = reason;
  strike.removedAt = now;
  await strike.save();

  const remainingActive = await StrikeRecord.countDocuments({ userId: strike.userId, status: 'ACTIVE' });
  const policy = await getStrikePolicy();
  const citizen = await User.findById(strike.userId);
  if (citizen) {
    citizen.activeStrikeCount = remainingActive;
    if (remainingActive < 2) {
      citizen.restrictedUntil = null;
    }
    let reinstated = false;
    if (citizen.status === 'SUSPENDED' && remainingActive < policy.maxStrikes) {
      citizen.status = 'ACTIVE';
      citizen.suspensionReason = '';
      citizen.suspendedAt = null;
      reinstated = true;
    }
    await citizen.save();
    await invalidateAuthCache(citizen._id);

    await createNotification({
      recipientUserId: citizen._id,
      type: reinstated ? NOTIFICATION_TYPES.ACCOUNT_REINSTATED : NOTIFICATION_TYPES.STRIKE_REMOVED,
      title: reinstated ? 'Account Reinstated & Strike Removed' : 'Strike Removed After Review',
      body: `An administrator removed Strike #${strike.strikeNumber} (${reason}). Active strikes: ${remainingActive}/${policy.maxStrikes}.`
    });
  }

  await recordAuditLog({
    actorUserId: adminUserId,
    actorRole: ROLES.SUPER_ADMIN,
    action: 'STRIKE_REMOVED',
    resourceType: 'StrikeRecord',
    resourceId: strike._id,
    targetUserId: strike.userId,
    reason,
    metadata: { remainingActive },
    req
  });

  return { strike, activeStrikeCount: remainingActive, userStatus: citizen?.status || 'ACTIVE' };
}

export async function reinstateUserByAdmin({ userId, adminUserId, reason, clearAllStrikes = false, req = null }) {
  const user = await User.findOne({ _id: userId, role: ROLES.CITIZEN });
  if (!user) throw new NotFoundError('Citizen account not found');

  user.status = 'ACTIVE';
  user.restrictedUntil = null;
  user.suspensionReason = '';
  user.suspendedAt = null;

  if (clearAllStrikes) {
    await StrikeRecord.updateMany(
      { userId: user._id, status: 'ACTIVE' },
      { status: 'REMOVED', removedBy: adminUserId, removalReason: reason, removedAt: new Date() }
    );
    user.activeStrikeCount = 0;
  }
  await user.save();
  await invalidateAuthCache(user._id);

  await createNotification({
    recipientUserId: user._id,
    type: NOTIFICATION_TYPES.ACCOUNT_REINSTATED,
    title: 'Your JanVaani account has been reinstated',
    body: `An administrator reinstated your account (${reason}).`
  });

  await recordAuditLog({
    actorUserId: adminUserId,
    actorRole: ROLES.SUPER_ADMIN,
    action: 'CITIZEN_REINSTATED',
    resourceType: 'User',
    resourceId: user._id,
    targetUserId: user._id,
    reason,
    metadata: { clearAllStrikes },
    req
  });

  return user;
}

export async function submitAppealByCitizen({ userId, type, reason, evidenceNote = '', strikeRecordId = null, moderationCaseId = null }) {
  const existingPending = await AppealRequest.findOne({ userId, status: 'PENDING' }).lean();
  if (existingPending) {
    throw new ConflictError('You already have a pending moderation appeal under review');
  }

  const appeal = await AppealRequest.create({
    userId,
    type,
    reason,
    evidenceNote,
    strikeRecordId: strikeRecordId || null,
    moderationCaseId: moderationCaseId || null,
    status: 'PENDING'
  });

  const superAdmins = await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean();
  await Promise.all(
    superAdmins.map((sa) =>
      createNotification({
        recipientUserId: sa._id,
        type: NOTIFICATION_TYPES.ADMIN_REVIEW_REQUIRED,
        title: `New Citizen Appeal Submitted (${type.replace(/_/g, ' ')})`,
        body: `A citizen submitted a moderation/suspension appeal for review.`,
        metadata: { appealId: String(appeal._id) }
      })
    )
  );

  return appeal;
}

export async function reviewAppealByAdmin({ appealId, adminUserId, decision, decisionNote, req = null }) {
  const appeal = await AppealRequest.findById(appealId);
  if (!appeal) throw new NotFoundError('Appeal request not found');
  if (appeal.status !== 'PENDING') throw new ConflictError(`Appeal is already ${appeal.status}`);

  const now = new Date();
  appeal.status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  appeal.reviewedBy = adminUserId;
  appeal.decisionNote = decisionNote;
  appeal.reviewedAt = now;
  await appeal.save();

  if (decision === 'APPROVE') {
    if (appeal.strikeRecordId) {
      const targetStrike = await StrikeRecord.findById(appeal.strikeRecordId).lean();
      if (targetStrike && targetStrike.status === 'ACTIVE') {
        await removeStrikeByAdmin({
          strikeId: appeal.strikeRecordId,
          adminUserId,
          reason: `Appeal approved: ${decisionNote}`,
          req
        });
      }
    }
    if (appeal.moderationCaseId) {
      const targetCase = await ModerationCase.findById(appeal.moderationCaseId).lean();
      if (targetCase && targetCase.status === 'PENDING_REVIEW') {
        await reviewModerationCase({
          caseId: appeal.moderationCaseId,
          adminUserId,
          decision: 'DISMISS',
          notes: `Appeal approved: ${decisionNote}`,
          req
        });
      }
    }
    const targetUser = await User.findById(appeal.userId).lean();
    if (targetUser && targetUser.status === 'SUSPENDED') {
      await reinstateUserByAdmin({
        userId: appeal.userId,
        adminUserId,
        reason: `Appeal approved: ${decisionNote}`,
        clearAllStrikes: appeal.type === 'SUSPENSION_APPEAL' && !appeal.strikeRecordId,
        req
      });
    }
  }

  await createNotification({
    recipientUserId: appeal.userId,
    type: NOTIFICATION_TYPES.APPEAL_DECISION,
    title: `Appeal ${decision === 'APPROVE' ? 'Approved' : 'Rejected'}`,
    body: `Your ${appeal.type.replace(/_/g, ' ').toLowerCase()} decision: ${decisionNote}`
  });

  await recordAuditLog({
    actorUserId: adminUserId,
    actorRole: ROLES.SUPER_ADMIN,
    action: `APPEAL_${appeal.status}`,
    resourceType: 'AppealRequest',
    resourceId: appeal._id,
    targetUserId: appeal.userId,
    reason: decisionNote,
    req
  });

  return appeal;
}
