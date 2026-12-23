import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { AUTHORITY_LEVELS, ROLES } from '../config/constants.js';
import { getRedis } from '../config/redis.js';
import { AuthorityProfile, User } from '../models/index.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

const AUTH_CACHE_PREFIX = 'cache:auth:user:';
const AUTH_CACHE_TTL_SEC = 15;

function toObjectIdIfValid(val) {
  if (!val) return val;
  if (val instanceof mongoose.Types.ObjectId) return val;
  return mongoose.Types.ObjectId.isValid(val) ? new mongoose.Types.ObjectId(String(val)) : val;
}

function hydrateAuthorityProfile(profile) {
  if (!profile) return null;
  return {
    ...profile,
    _id: toObjectIdIfValid(profile._id),
    userId: toObjectIdIfValid(profile.userId),
    nagarPalikaId: toObjectIdIfValid(profile.nagarPalikaId),
    blockId: toObjectIdIfValid(profile.blockId),
    wardId: toObjectIdIfValid(profile.wardId),
    departmentId: toObjectIdIfValid(profile.departmentId)
  };
}

export async function invalidateAuthCache(userId) {
  if (!userId) return;
  try {
    await getRedis().del(`${AUTH_CACHE_PREFIX}${String(userId)}`);
  } catch {
    // Non-fatal: cache entry expires within AUTH_CACHE_TTL_SEC
  }
}

async function resolveAuthenticatedUser(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtAccessSecret);
  } catch {
    throw new UnauthorizedError('Invalid or expired access token', 'INVALID_ACCESS_TOKEN');
  }

  const cacheKey = `${AUTH_CACHE_PREFIX}${decoded.sub}`;
  let subject = null;

  try {
    const cachedRaw = await getRedis().get(cacheKey);
    if (cachedRaw) {
      subject = JSON.parse(cachedRaw);
    }
  } catch {
    subject = null;
  }

  if (!subject) {
    const user = await User.findById(decoded.sub).lean();
    if (!user) {
      throw new UnauthorizedError('Account not found', 'USER_NOT_FOUND');
    }

    let authorityProfile = null;
    if (user.role === ROLES.AUTHORITY) {
      authorityProfile = await AuthorityProfile.findOne({ userId: user._id, isActive: true }).lean();
      if (!authorityProfile) {
        throw new ForbiddenError('Authority profile is missing or deactivated', 'AUTHORITY_INACTIVE');
      }
    }

    subject = {
      id: String(user._id),
      role: user.role,
      status: user.status,
      restrictedUntil: user.restrictedUntil || null,
      tokenVersion: user.tokenVersion ?? 0,
      isVerified: user.isVerified,
      authorityProfile
    };

    try {
      await getRedis().set(cacheKey, JSON.stringify(subject), 'EX', AUTH_CACHE_TTL_SEC);
    } catch {
      // Non-fatal cache write failure
    }
  }

  if (subject.status === 'LOCKED' || (subject.status !== 'ACTIVE' && subject.role !== ROLES.CITIZEN)) {
    throw new ForbiddenError('Account is suspended or locked', 'ACCOUNT_INACTIVE');
  }
  if ((subject.tokenVersion ?? 0) !== (decoded.tv ?? 0)) {
    throw new UnauthorizedError('Session has been invalidated. Please log in again.', 'SESSION_REVOKED');
  }
  if (subject.role === ROLES.AUTHORITY && !subject.authorityProfile) {
    throw new ForbiddenError('Authority profile is missing or deactivated', 'AUTHORITY_INACTIVE');
  }

  return {
    id: subject.id,
    _id: toObjectIdIfValid(subject.id),
    role: subject.role,
    status: subject.status,
    restrictedUntil: subject.restrictedUntil ? new Date(subject.restrictedUntil) : null,
    isVerified: subject.isVerified,
    authorityProfile: hydrateAuthorityProfile(subject.authorityProfile)
  };
}

/**
 * Blocks suspended citizens (and Strike-2 cooldown citizens on report submission) at the backend API layer
 * while preserving their read access to existing reports, notifications, verification, and appeal filing.
 */
export function requireNotSuspended({ enforceCooldown = false } = {}) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (req.user.status === 'SUSPENDED') {
      return next(
        new ForbiddenError(
          'Your account is suspended due to confirmed policy violations. Existing reports remain preserved and you may submit an appeal.',
          'ACCOUNT_SUSPENDED'
        )
      );
    }
    if (enforceCooldown && req.user.restrictedUntil && req.user.restrictedUntil > new Date()) {
      return next(
        new ForbiddenError(
          `Your account is temporarily restricted from new submissions until ${req.user.restrictedUntil.toISOString()}.`,
          'ACCOUNT_TEMP_RESTRICTED'
        )
      );
    }
    return next();
  };
}

export async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing Bearer authorization header');
    }
    const token = header.slice(7).trim();
    req.user = await resolveAuthenticatedUser(token);
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      const token = header.slice(7).trim();
      req.user = await resolveAuthenticatedUser(token);
    }
  } catch {
    req.user = null;
  }
  next();
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ForbiddenError(`Access denied for role ${req.user.role}`));
    }
    return next();
  };
}

export function requireAuthorityLevel(...allowedLevels) {
  return (req, _res, next) => {
    if (!req.user) return next(new UnauthorizedError());
    if (req.user.role === ROLES.SUPER_ADMIN) return next();
    if (req.user.role !== ROLES.AUTHORITY || !req.user.authorityProfile) {
      return next(new ForbiddenError('Authority role required'));
    }
    if (!allowedLevels.includes(req.user.authorityProfile.authorityLevel)) {
      return next(new ForbiddenError('Insufficient authority level'));
    }
    return next();
  };
}

export function buildAuthorityScopeFilter(reqUser) {
  if (!reqUser) return { _id: null };
  if (reqUser.role === ROLES.SUPER_ADMIN) return {};
  if (reqUser.role !== ROLES.AUTHORITY || !reqUser.authorityProfile) return { _id: null };

  const prof = reqUser.authorityProfile;
  const deptFilter = prof.departmentId
    ? { $or: [{ departmentId: prof.departmentId }, { assignedAuthorityId: prof._id }] }
    : {};

  // Non-SuperAdmin authorities must never see complaints held pending moderation
  const visibilityFilter = { moderationStatus: { $nin: ['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'] } };

  if (prof.authorityLevel === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD) {
    return { nagarPalikaId: prof.nagarPalikaId, ...deptFilter, ...visibilityFilter };
  }
  if (prof.authorityLevel === AUTHORITY_LEVELS.DEPARTMENT_HEAD) {
    return { nagarPalikaId: prof.nagarPalikaId, ...deptFilter, ...visibilityFilter };
  }
  if (prof.authorityLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY) {
    return { nagarPalikaId: prof.nagarPalikaId, blockId: prof.blockId, ...deptFilter, ...visibilityFilter };
  }
  if (prof.authorityLevel === AUTHORITY_LEVELS.WARD_AUTHORITY) {
    return {
      nagarPalikaId: prof.nagarPalikaId,
      blockId: prof.blockId,
      wardId: prof.wardId,
      ...deptFilter,
      ...visibilityFilter
    };
  }
  return { _id: null };
}

export function canAuthorityAccessIssue(reqUser, issue) {
  if (!reqUser || !issue) return false;
  if (reqUser.role === ROLES.SUPER_ADMIN) return true;
  if (reqUser.role !== ROLES.AUTHORITY || !reqUser.authorityProfile) return false;
  if (['HELD_FOR_REVIEW', 'CONFIRMED_VIOLATION'].includes(issue.moderationStatus)) return false;

  const prof = reqUser.authorityProfile;
  const issueNp = String(issue.nagarPalikaId?._id || issue.nagarPalikaId || '');
  const issueBlock = String(issue.blockId?._id || issue.blockId || '');
  const issueWard = String(issue.wardId?._id || issue.wardId || '');
  const issueDept = String(issue.departmentId?._id || issue.departmentId || '');
  const issueAssigned = String(issue.assignedAuthorityId?._id || issue.assignedAuthorityId || '');

  if (prof.departmentId) {
    const deptMatches =
      issueDept === String(prof.departmentId) || issueAssigned === String(prof._id);
    if (!deptMatches) return false;
  }

  if (prof.authorityLevel === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD) {
    return issueNp === String(prof.nagarPalikaId);
  }
  if (prof.authorityLevel === AUTHORITY_LEVELS.DEPARTMENT_HEAD) {
    return issueNp === String(prof.nagarPalikaId);
  }
  if (prof.authorityLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY) {
    return issueNp === String(prof.nagarPalikaId) && issueBlock === String(prof.blockId);
  }
  if (prof.authorityLevel === AUTHORITY_LEVELS.WARD_AUTHORITY) {
    return (
      issueNp === String(prof.nagarPalikaId) &&
      issueBlock === String(prof.blockId) &&
      issueWard === String(prof.wardId)
    );
  }
  return false;
}

export function canManageAuthorityLevel(creatorUser, targetLevel) {
  if (creatorUser.role === ROLES.SUPER_ADMIN) return true;
  if (creatorUser.role !== ROLES.AUTHORITY || !creatorUser.authorityProfile) return false;

  const level = creatorUser.authorityProfile.authorityLevel;
  if (level === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD) {
    return (
      targetLevel === AUTHORITY_LEVELS.DEPARTMENT_HEAD ||
      targetLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY ||
      targetLevel === AUTHORITY_LEVELS.WARD_AUTHORITY
    );
  }
  if (level === AUTHORITY_LEVELS.BLOCK_AUTHORITY) {
    return targetLevel === AUTHORITY_LEVELS.WARD_AUTHORITY;
  }
  return false;
}
