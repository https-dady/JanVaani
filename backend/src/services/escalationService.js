import { AUTHORITY_LEVELS, ISSUE_STATUS, NOTIFICATION_TYPES, ROLES } from '../config/constants.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  AuthorityProfile,
  EscalationHistory,
  Issue,
  IssueStatusHistory,
  PlatformSetting,
  User,
  VerificationRecord
} from '../models/index.js';
import { createNotification, emitSocketEvent, notifyIssueParticipants } from './notificationService.js';
import { prepareDay9SocialAwarenessPosts } from './socialMediaService.js';

const NON_ESCALATABLE_STATUSES = [
  ISSUE_STATUS.SOLVED,
  ISSUE_STATUS.RESOLUTION_SUBMITTED,
  ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION,
  ISSUE_STATUS.VERIFICATION_EXPIRED
];

async function getEscalationThresholds() {
  const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  return {
    day3: settings?.escalationHours?.day3 || env.escalationDay3Hours,
    day5: settings?.escalationHours?.day5 || env.escalationDay5Hours,
    day7: settings?.escalationHours?.day7 || env.escalationDay7Hours,
    day9: settings?.escalationHours?.day9 || env.escalationDay9Hours,
    reopenFastTrack: settings?.escalationHours?.reopenFastTrack || env.reopenFastTrackHours
  };
}

async function resolveTargetForLevel(issue, targetLevel) {
  if (targetLevel === 1 && issue.blockId) {
    const blockAuth = await AuthorityProfile.findOne({
      isActive: true,
      blockId: issue.blockId,
      authorityLevel: AUTHORITY_LEVELS.BLOCK_AUTHORITY
    }).lean();
    return {
      authorityProfile: blockAuth,
      userIds: blockAuth ? [blockAuth.userId] : [],
      label: 'Block Authority'
    };
  }

  if ((targetLevel === 2 || targetLevel === 3) && issue.nagarPalikaId) {
    const npHead = await AuthorityProfile.findOne({
      isActive: true,
      nagarPalikaId: issue.nagarPalikaId,
      authorityLevel: AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD
    }).lean();

    const superAdmins =
      targetLevel === 3 ? await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean() : [];

    return {
      authorityProfile: npHead,
      userIds: [...(npHead ? [npHead.userId] : []), ...superAdmins.map((u) => u._id)],
      label: targetLevel === 2 ? 'Nagar Palika Head' : 'Nagar Palika Admin & Super Admin Monitor'
    };
  }

  if (targetLevel === 4) {
    const superAdmins = await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean();
    return {
      authorityProfile: null,
      userIds: superAdmins.map((u) => u._id),
      label: 'Super Admin & Public Social Awareness'
    };
  }

  return { authorityProfile: null, userIds: [], label: 'Higher Authority' };
}

export async function runEscalationSweep(now = new Date()) {
  const thresholds = await getEscalationThresholds();

  const candidates = await Issue.find({
    status: { $nin: NON_ESCALATABLE_STATUSES },
    escalationLevel: { $lt: 4 },
    nextEscalationAt: { $lte: now }
  }).limit(100);

  let escalatedCount = 0;

  for (const issue of candidates) {
    const elapsedHours = (now.getTime() - new Date(issue.createdAt).getTime()) / (1000 * 60 * 60);
    let targetLevel = issue.escalationLevel;

    if (issue.reopenedCount > 0 && issue.escalationLevel < 2) {
      targetLevel = issue.reopenedCount >= 2 ? 4 : 2;
    } else if (elapsedHours >= thresholds.day9 && issue.escalationLevel < 4) {
      targetLevel = 4;
    } else if (elapsedHours >= thresholds.day7 && issue.escalationLevel < 3) {
      targetLevel = 3;
    } else if (elapsedHours >= thresholds.day5 && issue.escalationLevel < 2) {
      targetLevel = 2;
    } else if (elapsedHours >= thresholds.day3 && issue.escalationLevel < 1) {
      targetLevel = 1;
    } else {
      // Advance at least 1 level if nextEscalationAt explicitly fired (e.g., reopened or admin override)
      targetLevel = Math.min(4, issue.escalationLevel + 1);
    }

    if (targetLevel <= issue.escalationLevel) continue;

    const previousStatus = issue.status;
    const previousLevel = issue.escalationLevel;
    const previousAuthorityId = issue.assignedAuthorityId;
    const target = await resolveTargetForLevel(issue, targetLevel);

    issue.escalationLevel = targetLevel;
    issue.status = ISSUE_STATUS.ESCALATED;
    if (target.authorityProfile) {
      issue.assignedAuthorityId = target.authorityProfile._id;
    }
    if (targetLevel >= 4) {
      issue.isHighlyEscalated = true;
      issue.nextEscalationAt = null;
    } else {
      const nextHourMap = {
        1: thresholds.day5,
        2: thresholds.day7,
        3: thresholds.day9
      };
      const nextHrs = nextHourMap[targetLevel] || thresholds.day9;
      issue.nextEscalationAt = new Date(new Date(issue.createdAt).getTime() + nextHrs * 3600 * 1000);
    }

    const triggerReason =
      targetLevel === 4
        ? 'Day 9 SLA breach — escalated to Super Admin & public awareness workflow triggered'
        : targetLevel === 3
          ? 'Day 7 SLA breach — high-level alert for Nagar Palika & Super Admin dashboard'
          : targetLevel === 2
            ? 'Day 5 SLA breach — escalated to Nagar Palika Head'
            : 'Day 3 SLA breach — no resolution action taken by Ward Authority; escalated to Block Authority';

    issue.latestPublicUpdate = `Issue escalated to ${target.label} (Level ${targetLevel}).`;
    await issue.save();

    await EscalationHistory.create({
      issueId: issue._id,
      fromLevel: previousLevel,
      toLevel: targetLevel,
      fromAuthorityId: previousAuthorityId,
      toAuthorityId: target.authorityProfile?._id || null,
      targetRoleLabel: target.label,
      triggerReason,
      elapsedHours: Math.round(elapsedHours * 10) / 10,
      socialAlertTriggered: targetLevel === 4,
      escalatedAt: now
    });

    await IssueStatusHistory.create({
      issueId: issue._id,
      previousStatus,
      newStatus: ISSUE_STATUS.ESCALATED,
      changedByRole: 'SYSTEM',
      changedByLabel: 'Automated Escalation Engine',
      publicNote: triggerReason,
      timestamp: now
    });

    // Notify targeted authority level + Super Admin
    for (const uid of target.userIds) {
      await createNotification({
        recipientUserId: uid,
        type: NOTIFICATION_TYPES.ISSUE_ESCALATED,
        title: `Escalation Level ${targetLevel}: ${issue.issueCode}`,
        body: `${issue.title} has escalated to ${target.label}.`,
        issueId: issue._id,
        metadata: { escalationLevel: targetLevel }
      });
    }

    // Notify reporting citizen & engaged participants
    await notifyIssueParticipants({
      issue,
      type: NOTIFICATION_TYPES.ISSUE_ESCALATED,
      title: `Issue ${issue.issueCode} escalated`,
      body: `Your civic report "${issue.title}" was escalated to ${target.label}.`,
      metadata: { escalationLevel: targetLevel }
    });

    if (targetLevel === 4) {
      await prepareDay9SocialAwarenessPosts(issue);
    }

    emitSocketEvent(
      [
        `issue:${String(issue._id)}`,
        issue.wardId ? `jurisdiction:ward:${String(issue.wardId)}` : null,
        issue.blockId ? `jurisdiction:block:${String(issue.blockId)}` : null,
        issue.nagarPalikaId ? `jurisdiction:np:${String(issue.nagarPalikaId)}` : null,
        'jurisdiction:super_admin'
      ],
      'issue:escalated',
      {
        issueId: String(issue._id),
        issueCode: issue.issueCode,
        escalationLevel: targetLevel,
        status: issue.status
      }
    );

    escalatedCount += 1;
  }

  return escalatedCount;
}

export async function runVerificationExpirySweep(now = new Date()) {
  const expiredIssues = await Issue.find({
    status: ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION,
    verificationDeadline: { $lte: now }
  }).limit(100);

  let expiredCount = 0;
  for (const issue of expiredIssues) {
    const previousStatus = issue.status;
    issue.status = ISSUE_STATUS.VERIFICATION_EXPIRED;
    issue.latestPublicUpdate =
      'Citizen 3-day verification window expired. Issue moved to administrative review (not auto-closed).';
    await issue.save();

    await VerificationRecord.updateMany(
      { issueId: issue._id, decision: 'PENDING' },
      { decision: 'EXPIRED', decidedAt: now }
    );

    await IssueStatusHistory.create({
      issueId: issue._id,
      previousStatus,
      newStatus: ISSUE_STATUS.VERIFICATION_EXPIRED,
      changedByRole: 'SYSTEM',
      changedByLabel: 'Verification Expiry Worker',
      publicNote:
        '3-day citizen verification window elapsed without confirmation. Queued for administrative review.',
      timestamp: now
    });

    await notifyIssueParticipants({
      issue,
      type: NOTIFICATION_TYPES.VERIFICATION_EXPIRED,
      title: `Verification expired for ${issue.issueCode}`,
      body: 'The 3-day verification window ended without a response. Marked for administrative review.',
      includeEngagedCitizens: false
    });

    const superAdmins = await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean();
    for (const sa of superAdmins) {
      await createNotification({
        recipientUserId: sa._id,
        type: NOTIFICATION_TYPES.VERIFICATION_EXPIRED,
        title: `Verification Review Required: ${issue.issueCode}`,
        body: `Citizen did not verify ${issue.title} within 3 days; administrative review required.`,
        issueId: issue._id
      });
    }

    expiredCount += 1;
  }

  return expiredCount;
}

let escalationTimer = null;

export function startBackgroundWorkers() {
  if (env.nodeEnv === 'test' || escalationTimer) return;
  escalationTimer = setInterval(async () => {
    try {
      const [escalated, expired] = await Promise.all([
        runEscalationSweep(),
        runVerificationExpirySweep()
      ]);
      if (escalated > 0 || expired > 0) {
        logger.info('Background SLA sweep completed', { escalated, expired });
      }
    } catch (err) {
      logger.error('Background SLA sweep error', { error: err.message });
    }
  }, env.escalationSweepIntervalMs);
}

export function stopBackgroundWorkers() {
  if (escalationTimer) {
    clearInterval(escalationTimer);
    escalationTimer = null;
  }
}
