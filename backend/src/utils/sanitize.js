import { CATEGORY_LABELS, PUBLIC_REPORTER_NAME } from '../config/constants.js';

const AVATAR_PALETTE = ['#0E7A5F', '#FD8549', '#141E2B', '#B45309', '#1D4ED8'];

function pickAvatarColor(seedText = '') {
  let sum = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    sum = (sum + seedText.charCodeAt(i)) % AVATAR_PALETTE.length;
  }
  return AVATAR_PALETTE[sum];
}

/**
 * Strips all private reporter identity fields so citizens and authorities
 * only ever see the anonymous "JanVaani User" public representation.
 */
export function sanitizeIssue(issueDoc, options = {}) {
  if (!issueDoc) return null;
  const obj = typeof issueDoc.toObject === 'function' ? issueDoc.toObject() : { ...issueDoc };
  const {
    viewerUserId = null,
    isHypedByViewer = false,
    includeAuthorityContext = false,
    distanceMeters = null,
    mediaUrls = null
  } = options;

  const isOwnReport =
    viewerUserId && obj.reporterUserId && String(obj.reporterUserId._id || obj.reporterUserId) === String(viewerUserId);

  const normalizedMediaUrls = Array.from(
    new Set(
      [
        ...(Array.isArray(mediaUrls) ? mediaUrls : []),
        obj.primaryPhotoUrl
      ].filter((u) => typeof u === 'string' && u.trim().length > 0)
    )
  );

  const sanitized = {
    id: String(obj._id),
    issueCode: obj.issueCode,
    title: obj.title,
    description: obj.description,
    category: obj.category,
    categoryLabel: CATEGORY_LABELS[obj.category] || obj.category,
    severity: obj.severity,
    status: obj.status,
    reporter: {
      displayName: PUBLIC_REPORTER_NAME,
      handle: `@janvaani_${String(obj.issueCode || 'civic').toLowerCase().replace(/[^a-z0-9]/g, '').slice(-4) || 'user'}`,
      avatarInitials: 'JV',
      avatarColor: pickAvatarColor(obj.issueCode || String(obj._id)),
      avatarUrl: null,
      isAnonymous: true
    },
    isOwnReport: Boolean(isOwnReport),
    location: obj.location,
    coordinates: obj.location?.coordinates
      ? { lng: obj.location.coordinates[0], lat: obj.location.coordinates[1] }
      : null,
    addressText: obj.addressText,
    landmark: obj.landmark,
    nagarPalika: obj.nagarPalikaId && typeof obj.nagarPalikaId === 'object' && obj.nagarPalikaId.name
      ? { id: String(obj.nagarPalikaId._id), name: obj.nagarPalikaId.name, code: obj.nagarPalikaId.code }
      : obj.nagarPalikaId ? { id: String(obj.nagarPalikaId) } : null,
    block: obj.blockId && typeof obj.blockId === 'object' && obj.blockId.name
      ? { id: String(obj.blockId._id), name: obj.blockId.name, code: obj.blockId.code }
      : obj.blockId ? { id: String(obj.blockId) } : null,
    ward: obj.wardId && typeof obj.wardId === 'object' && obj.wardId.name
      ? { id: String(obj.wardId._id), name: obj.wardId.name, wardNumber: obj.wardId.wardNumber, code: obj.wardId.code }
      : obj.wardId ? { id: String(obj.wardId) } : null,
    department: obj.departmentId && typeof obj.departmentId === 'object' && obj.departmentId.name
      ? { id: String(obj.departmentId._id), name: obj.departmentId.name, code: obj.departmentId.code }
      : obj.departmentId ? { id: String(obj.departmentId) } : null,
    primaryPhotoUrl: obj.primaryPhotoUrl,
    mediaUrls: normalizedMediaUrls,
    aiAnalysis: obj.aiAnalysis || null,
    hypeCount: obj.hypeCount ?? 0,
    commentCount: obj.commentCount ?? 0,
    shareCount: obj.shareCount ?? 0,
    duplicateReportCount: obj.duplicateReportCount ?? 1,
    isHypedByViewer: Boolean(isHypedByViewer),
    escalationLevel: obj.escalationLevel ?? 0,
    isHighlyEscalated: Boolean(obj.isHighlyEscalated),
    isDisputed: Boolean(obj.isDisputed),
    reopenedCount: obj.reopenedCount ?? 0,
    routingMethod: obj.routingMethod || 'UNASSIGNED',
    routingStatus: obj.routingStatus || 'ROUTED',
    routingNotes: obj.routingNotes || '',
    evidenceSource: obj.evidenceSource || 'LIVE_CAMERA',
    moderationStatus: obj.moderationStatus || 'CLEAR',
    moderationReason: obj.moderationReason || '',
    responseDueAt: obj.responseDueAt || null,
    firstResponseAt: obj.firstResponseAt || null,
    slaDueAt: obj.slaDueAt,
    slaReminderSentAt: obj.slaReminderSentAt || null,
    slaBreachedAt: obj.slaBreachedAt || null,
    nextEscalationAt: obj.nextEscalationAt,
    verificationDeadline: obj.verificationDeadline,
    resolvedAt: obj.resolvedAt,
    integrityFlag: obj.integrityFlag || 'VERIFIED',
    latestPublicUpdate: obj.latestPublicUpdate,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt
  };

  if (distanceMeters !== null) {
    sanitized.distanceMeters = Math.round(distanceMeters);
  }

  if (includeAuthorityContext && obj.assignedAuthorityId && typeof obj.assignedAuthorityId === 'object') {
    sanitized.assignedAuthority = {
      id: String(obj.assignedAuthorityId._id),
      designation: obj.assignedAuthorityId.designation,
      authorityLevel: obj.assignedAuthorityId.authorityLevel,
      employeeCode: obj.assignedAuthorityId.employeeCode
    };
  }

  return sanitized;
}

export function sanitizeComment(commentDoc, viewerUserId = null) {
  if (!commentDoc) return null;
  const obj = typeof commentDoc.toObject === 'function' ? commentDoc.toObject() : { ...commentDoc };
  const isAuthor = viewerUserId && String(obj.authorUserId) === String(viewerUserId);
  const displayLabel = obj.authorRole === 'CITIZEN' ? PUBLIC_REPORTER_NAME : obj.authorDisplayName;
  return {
    id: String(obj._id),
    issueId: String(obj.issueId),
    parentCommentId: obj.parentCommentId ? String(obj.parentCommentId) : null,
    authorDisplayName: displayLabel,
    authorAvatarInitials: obj.authorRole === 'CITIZEN' ? 'JV' : (displayLabel || 'AU').slice(0, 2).toUpperCase(),
    authorAvatarColor: pickAvatarColor(String(obj._id)),
    authorRole: obj.authorRole,
    isOwnComment: Boolean(isAuthor),
    body: obj.isDeleted ? '[Comment deleted by user]' : obj.body,
    isEdited: Boolean(obj.isEdited),
    editedAt: obj.editedAt,
    isDeleted: Boolean(obj.isDeleted),
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt
  };
}
