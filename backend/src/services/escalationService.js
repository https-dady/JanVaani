import {
  AUTHORITY_LEVELS,
  DEFAULT_SEVERITY_SLAS,
  ISSUE_STATUS,
  NOTIFICATION_TYPES,
  ROLES
} from '../config/constants.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  AuthorityProfile,
  Department,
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

async function getEscalationConfig(departmentId = null) {
  const [settings, department] = await Promise.all([
    PlatformSetting.findOne({ key: 'GLOBAL' }).lean(),
    departmentId ? Department.findById(departmentId).lean() : Promise.resolve(null)
  ]);

  return {
    settings,
    department,
    thresholds: {
      day3: settings?.escalationHours?.day3 || env.escalationDay3Hours,
      day5: settings?.escalationHours?.day5 || env.escalationDay5Hours,
      day7: settings?.escalationHours?.day7 || env.escalationDay7Hours,
      day9: settings?.escalationHours?.day9 || env.escalationDay9Hours,
      reopenFastTrack: settings?.escalationHours?.reopenFastTrack || env.reopenFastTrackHours
    },
    reminderRatio: settings?.slaReminderRatio || 0.75
  };
}

/**
 * Compute authoritative response deadline, resolution deadline, and initial escalation clock
 * using Department SLA/hierarchy overrides merged onto PlatformSetting severity SLAs.
 */
export function computeIssueSlaDeadlines({
  severity = 'MEDIUM',
  department = null,
  settings = null,
  now = new Date(),
  reopenedCount = 0
}) {
  const baseSeveritySla =
    settings?.severitySlas?.[severity] ||
    DEFAULT_SEVERITY_SLAS[severity] ||
    DEFAULT_SEVERITY_SLAS.MEDIUM;
  const deptOverride = department?.severitySlaOverrides?.[severity] || null;

  const responseHours = Number(deptOverride?.responseHours || baseSeveritySla.responseHours || 24);
  const resolutionHours = Number(
    deptOverride?.resolutionHours || department?.slaHours || baseSeveritySla.resolutionHours || 72
  );

  const customFirstStepHours =
    Array.isArray(department?.escalationHierarchy) && department.escalationHierarchy.length > 0
      ? [...department.escalationHierarchy].sort((a, b) => a.stepOrder - b.stepOrder)[0]?.escalateAfterHours
      : null;

  const day3Hours = settings?.escalationHours?.day3 || env.escalationDay3Hours;
  const reopenHours = settings?.escalationHours?.reopenFastTrack || env.reopenFastTrackHours;

  const firstEscalateHours =
    reopenedCount > 0 ? reopenHours : Number(customFirstStepHours || day3Hours);

  return {
    responseHours,
    resolutionHours,
    responseDueAt: new Date(now.getTime() + responseHours * 3600 * 1000),
    slaDueAt: new Date(now.getTime() + resolutionHours * 3600 * 1000),
    nextEscalationAt: new Date(now.getTime() + firstEscalateHours * 3600 * 1000)
  };
}

async function resolveTargetForRoleLevel(issue, roleLevel, labelOverride = null) {
  if (roleLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY && issue.blockId) {
    const blockAuth = await AuthorityProfile.findOne({
      isActive: true,
      isTemporarilyUnavailable: { $ne: true },
      blockId: issue.blockId,
      authorityLevel: AUTHORITY_LEVELS.BLOCK_AUTHORITY
    }).lean();
    return {
      authorityProfile: blockAuth,
      userIds: blockAuth ? [blockAuth.userId] : [],
      label: labelOverride || 'Block Authority'
    };
  }

  if (roleLevel === AUTHORITY_LEVELS.DEPARTMENT_HEAD && issue.nagarPalikaId) {
    const deptHead = await AuthorityProfile.findOne({
      isActive: true,
      isTemporarilyUnavailable: { $ne: true },
      nagarPalikaId: issue.nagarPalikaId,
      ...(issue.departmentId ? { departmentId: issue.departmentId } : {}),
      authorityLevel: AUTHORITY_LEVELS.DEPARTMENT_HEAD
    }).lean();
    if (deptHead) {
      return {
        authorityProfile: deptHead,
        userIds: [deptHead.userId],
        label: labelOverride || 'Department Head'
      };
    }
    // Fallback to NP Head in same Nagar Palika if Department Head not provisioned
  }

  if (roleLevel === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD && issue.nagarPalikaId) {
    const npHead = await AuthorityProfile.findOne({
      isActive: true,
      isTemporarilyUnavailable: { $ne: true },
      nagarPalikaId: issue.nagarPalikaId,
      authorityLevel: AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD
    }).lean();
    return {
      authorityProfile: npHead,
      userIds: npHead ? [npHead.userId] : [],
      label: labelOverride || 'Nagar Palika Head'
    };
  }

  if (roleLevel === ROLES.SUPER_ADMIN) {
    const superAdmins = await User.find({ role: ROLES.SUPER_ADMIN, status: 'ACTIVE' }).select('_id').lean();
    return {
      authorityProfile: null,
      userIds: superAdmins.map((u) => u._id),
      label: labelOverride || 'Super Admin & Public Social Awareness'
    };
  }

  return { authorityProfile: null, userIds: [], label: labelOverride || 'Higher Authority' };
}

async function resolveTargetForLevel(issue, targetLevel, department = null) {
  if (Array.isArray(department?.escalationHierarchy) && department.escalationHierarchy.length > 0) {
    const sorted = [...department.escalationHierarchy].sort((a, b) => a.stepOrder - b.stepOrder);
    const step = sorted.find((s) => s.stepOrder === targetLevel) || sorted[sorted.length - 1];
    if (step) {
      return resolveTargetForRoleLevel(issue, step.roleLevel, step.label);
    }
  }

  if (targetLevel === 1) {
    return resolveTargetForRoleLevel(issue, AUTHORITY_LEVELS.BLOCK_AUTHORITY, 'Block Authority');
  }

  if (targetLevel === 2) {
    return resolveTargetForRoleLevel(issue, AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD, 'Nagar Palika Head');
  }

  if (targetLevel === 3 && issue.nagarPalikaId) {
    const [npRes, saRes] = await Promise.all([
      resolveTargetForRoleLevel(issue, AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD),
      resolveTargetForRoleLevel(issue, ROLES.SUPER_ADMIN)
    ]);
    return {
      authorityProfile: npRes.authorityProfile,
      userIds: [...new Set([...npRes.userIds.map(String), ...saRes.userIds.map(String)])],
      label: 'Nagar Palika Admin & Super Admin Monitor'
    };
  }

  if (targetLevel >= 4) {
    return resolveTargetForRoleLevel(issue, ROLES.SUPER_ADMIN, 'Super Admin & Public Social Awareness');
  }

  return { authorityProfile: null, userIds: [], label: 'Higher Authority' };
}

/**
 * Send one-time approaching SLA reminders before formal breach/escalation.
 */
async function sendApproachingSlaReminders(now, reminderRatio = 0.75) {
  const candidates = await Issue.find({
    status: { $in: [ISSUE_STATUS.REPORTED, ISSUE_STATUS.SEEN_BY_AUTHORITY, ISSUE_STATUS.IN_PROGRESS, ISSUE_STATUS.REJECTED_REOPENED] },
    moderationStatus: { $nin: ['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'] },
    slaReminderSentAt: null,
    assignedAuthorityId: { $ne: null },
    $or: [{ responseDueAt: { $ne: null } }, { slaDueAt: { $ne: null } }]
  })
    .populate('assignedAuthorityId', 'userId')
    .limit(100)
    .lean();

  let reminderCount = 0;
  for (const iss of candidates) {
    const activeDeadline =
      iss.status === ISSUE_STATUS.REPORTED && iss.responseDueAt
        ? new Date(iss.responseDueAt)
        : iss.slaDueAt
          ? new Date(iss.slaDueAt)
          : null;

    if (!activeDeadline) continue;
    const baseline = new Date(iss.lastAuthorityActionAt || iss.createdAt);
    const totalMs = activeDeadline.getTime() - baseline.getTime();
    if (totalMs <= 0) continue;

    const elapsedMs = now.getTime() - baseline.getTime();
    if (elapsedMs < totalMs * reminderRatio) continue;

    const claimed = await Issue.findOneAndUpdate(
      { _id: iss._id, slaReminderSentAt: null },
      { $set: { slaReminderSentAt: now } },
      { new: true }
    );
    if (!claimed) continue;

    const targetUid = iss.assignedAuthorityId?.userId;
    if (targetUid) {
      const remainingMins = Math.max(0, Math.round((activeDeadline.getTime() - now.getTime()) / 60000));
      await createNotification({
        recipientUserId: targetUid,
        type: NOTIFICATION_TYPES.SLA_APPROACHING,
        title: `SLA Reminder: ${iss.issueCode}`,
        body: `${iss.title} (${iss.severity}) is approaching its deadline (~${remainingMins}m remaining).`,
        issueId: iss._id,
        metadata: { remainingMinutes: remainingMins }
      });
      reminderCount += 1;
    }
  }
  return reminderCount;
}

export async function runEscalationSweep(now = new Date()) {
  const { thresholds, reminderRatio } = await getEscalationConfig();
  await sendApproachingSlaReminders(now, reminderRatio);

  // Exclude citizen verification pending/resolved AND held fake-moderation complaints
  const candidates = await Issue.find({
    status: { $nin: NON_ESCALATABLE_STATUSES },
    moderationStatus: { $nin: ['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'] },
    escalationLevel: { $lt: 4 },
    $or: [
      { nextEscalationAt: { $lte: now } },
      { status: ISSUE_STATUS.REPORTED, responseDueAt: { $lte: now }, slaBreachedAt: null }
    ]
  }).limit(100);

  let escalatedCount = 0;

  for (const issue of candidates) {
    const dept = issue.departmentId ? await Department.findById(issue.departmentId).lean() : null;
    const customHierarchy =
      Array.isArray(dept?.escalationHierarchy) && dept.escalationHierarchy.length > 0
        ? [...dept.escalationHierarchy].sort((a, b) => a.stepOrder - b.stepOrder)
        : null;

    const baseTime = new Date(
      issue.reopenedCount > 0 && issue.lastAuthorityActionAt ? issue.lastAuthorityActionAt : issue.createdAt
    );
    const elapsedHours = Math.max(0, (now.getTime() - baseTime.getTime()) / (1000 * 60 * 60));

    // Handle initial response SLA overdue notification if escalation clock hasn't tripped yet
    if (
      issue.status === ISSUE_STATUS.REPORTED &&
      issue.responseDueAt &&
      new Date(issue.responseDueAt) <= now &&
      !issue.slaBreachedAt &&
      (!issue.nextEscalationAt || new Date(issue.nextEscalationAt) > now)
    ) {
      const breachClaimed = await Issue.findOneAndUpdate(
        { _id: issue._id, slaBreachedAt: null },
        { $set: { slaBreachedAt: now } },
        { new: true }
      );
      if (breachClaimed && issue.assignedAuthorityId) {
        const officer = await AuthorityProfile.findById(issue.assignedAuthorityId).select('userId').lean();
        if (officer?.userId) {
          await createNotification({
            recipientUserId: officer.userId,
            type: NOTIFICATION_TYPES.SLA_OVERDUE,
            title: `Response SLA Overdue: ${issue.issueCode}`,
            body: `Initial response deadline passed for "${issue.title}" (${issue.severity}). Immediate action required.`,
            issueId: issue._id
          });
        }
      }
      if (issue.nextEscalationAt && new Date(issue.nextEscalationAt) > now) {
        continue;
      }
    }

    if (issue.nextEscalationAt && new Date(issue.nextEscalationAt) > now) {
      continue;
    }

    let targetLevel = issue.escalationLevel;
    const maxCustomLevel = customHierarchy ? customHierarchy[customHierarchy.length - 1].stepOrder : 4;

    if (customHierarchy) {
      for (const step of customHierarchy) {
        if (elapsedHours >= step.escalateAfterHours && targetLevel < step.stepOrder) {
          targetLevel = step.stepOrder;
        }
      }
      if (targetLevel <= issue.escalationLevel) {
        targetLevel = Math.min(maxCustomLevel, issue.escalationLevel + 1);
      }
    } else if (issue.reopenedCount > 0 && issue.escalationLevel < 2) {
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
      targetLevel = Math.min(4, issue.escalationLevel + 1);
    }

    if (targetLevel <= issue.escalationLevel) continue;

    const previousStatus = issue.status;
    const previousLevel = issue.escalationLevel;
    const previousAuthorityId = issue.assignedAuthorityId;
    const target = await resolveTargetForLevel(issue, targetLevel, dept);

    let nextEscalationAt = null;
    if (customHierarchy) {
      const nextCustomStep = customHierarchy.find((s) => s.stepOrder > targetLevel);
      if (nextCustomStep) {
        nextEscalationAt = new Date(baseTime.getTime() + nextCustomStep.escalateAfterHours * 3600 * 1000);
      }
    } else if (targetLevel < 4) {
      const nextHourMap = {
        1: thresholds.day5,
        2: thresholds.day7,
        3: thresholds.day9
      };
      const nextHrs = nextHourMap[targetLevel] || thresholds.day9;
      nextEscalationAt = new Date(new Date(issue.createdAt).getTime() + nextHrs * 3600 * 1000);
    }

    const isTopLevel = targetLevel >= maxCustomLevel || targetLevel >= 4;
    const triggerReason = customHierarchy
      ? `Department escalation step ${targetLevel} (${target.label}) triggered after ${Math.round(elapsedHours * 10) / 10}h`
      : targetLevel === 4
        ? 'Day 9 SLA breach — escalated to Super Admin & public awareness workflow triggered'
        : targetLevel === 3
          ? 'Day 7 SLA breach — high-level alert for Nagar Palika & Super Admin dashboard'
          : targetLevel === 2
            ? 'Day 5 SLA breach — escalated to Nagar Palika Head'
            : 'Day 3 SLA breach — no resolution action taken by Ward Authority; escalated to Block Authority';

    // Atomic guard ensures duplicate concurrent workers never double-escalate the same level
    const claimedEscalation = await Issue.findOneAndUpdate(
      {
        _id: issue._id,
        escalationLevel: previousLevel,
        status: { $nin: NON_ESCALATABLE_STATUSES }
      },
      {
        $set: {
          escalationLevel: targetLevel,
          status: ISSUE_STATUS.ESCALATED,
          ...(target.authorityProfile ? { assignedAuthorityId: target.authorityProfile._id } : {}),
          isHighlyEscalated: isTopLevel,
          slaBreachedAt: issue.slaBreachedAt || now,
          nextEscalationAt,
          latestPublicUpdate: `Issue escalated to ${target.label} (Level ${targetLevel}).`
        }
      },
      { new: true }
    );

    if (!claimedEscalation) continue;

    await EscalationHistory.create({
      issueId: issue._id,
      fromLevel: previousLevel,
      toLevel: targetLevel,
      fromAuthorityId: previousAuthorityId,
      toAuthorityId: target.authorityProfile?._id || null,
      targetRoleLabel: target.label,
      triggerReason,
      elapsedHours: Math.round(elapsedHours * 10) / 10,
      socialAlertTriggered: isTopLevel,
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

    await notifyIssueParticipants({
      issue: claimedEscalation,
      type: NOTIFICATION_TYPES.ISSUE_ESCALATED,
      title: `Issue ${issue.issueCode} escalated`,
      body: `Your civic report "${issue.title}" was escalated to ${target.label}.`,
      metadata: { escalationLevel: targetLevel }
    });

    if (isTopLevel) {
      await prepareDay9SocialAwarenessPosts(claimedEscalation);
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
        status: claimedEscalation.status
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
    const claimed = await Issue.findOneAndUpdate(
      { _id: issue._id, status: ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION },
      {
        $set: {
          status: ISSUE_STATUS.VERIFICATION_EXPIRED,
          latestPublicUpdate:
            'Citizen 3-day verification window expired. Issue moved to administrative review (not auto-closed).'
        }
      },
      { new: true }
    );
    if (!claimed) continue;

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
      issue: claimed,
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
