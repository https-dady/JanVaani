import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AUTHORITY_LEVELS, ROLES } from '../config/constants.js';
import {
  AuthorityProfile,
  Block,
  Department,
  Issue,
  NagarPalika,
  User,
  Ward
} from '../models/index.js';
import { buildAuthorityScopeFilter, canManageAuthorityLevel, invalidateAuthCache } from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} from '../utils/errors.js';
import { escapeRegex, isValidMobileNumber, normalizeMobileNumber } from '../utils/geo.js';
import { sanitizeIssue } from '../utils/sanitize.js';

const createAuthoritySchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  mobileNumber: z.string().trim().min(8).max(20),
  email: z.string().email().optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  designation: z.string().trim().min(2).max(100),
  employeeCode: z.string().trim().min(2).max(40),
  authorityLevel: z.enum(Object.values(AUTHORITY_LEVELS)),
  nagarPalikaId: z.string().optional(),
  blockId: z.string().optional().nullable(),
  wardId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable()
});

export async function listScopedIssuesForAuthority(req, res) {
  const scopeFilter = buildAuthorityScopeFilter(req.user);
  const {
    status,
    category,
    severity,
    routingStatus,
    escalationLevel,
    isDisputed,
    wardId,
    blockId,
    nagarPalikaId,
    departmentId,
    search,
    page = '1',
    limit = '25'
  } = req.query;

  const query = { ...scopeFilter };
  if (status) query.status = status;
  if (category) query.category = category;
  if (severity) query.severity = severity;
  if (routingStatus) query.routingStatus = routingStatus;
  if (escalationLevel !== undefined && escalationLevel !== '') {
    query.escalationLevel = { $gte: Number(escalationLevel) };
  }
  if (isDisputed === 'true') query.isDisputed = true;
  if (departmentId && !scopeFilter.departmentId && !scopeFilter.$or) query.departmentId = departmentId;

  // Narrowing within caller's scope only
  if (nagarPalikaId && req.user.role === ROLES.SUPER_ADMIN) query.nagarPalikaId = nagarPalikaId;
  if (
    blockId &&
    (req.user.role === ROLES.SUPER_ADMIN ||
      req.user.authorityProfile?.authorityLevel === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD)
  ) {
    query.blockId = blockId;
  }
  if (
    wardId &&
    (req.user.role === ROLES.SUPER_ADMIN ||
      req.user.authorityProfile?.authorityLevel !== AUTHORITY_LEVELS.WARD_AUTHORITY)
  ) {
    query.wardId = wardId;
  }

  if (search && String(search).trim()) {
    const q = escapeRegex(String(search));
    if (q) {
      query.$or = [
        { issueCode: { $regex: q, $options: 'i' } },
        { title: { $regex: q, $options: 'i' } },
        { addressText: { $regex: q, $options: 'i' } }
      ];
    }
  }

  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));

  const [items, total] = await Promise.all([
    Issue.find(query)
      .populate('nagarPalikaId', 'name code')
      .populate('blockId', 'name code')
      .populate('wardId', 'name wardNumber code')
      .populate('departmentId', 'name code')
      .populate('assignedAuthorityId', 'designation authorityLevel employeeCode')
      .sort({ escalationLevel: -1, createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Issue.countDocuments(query)
  ]);

  res.json({
    success: true,
    data: {
      items: items.map((doc) => sanitizeIssue(doc, { includeAuthorityContext: true })),
      pagination: { page: pageNum, limit: limitNum, total }
    }
  });
}

export async function createSubordinateAuthority(req, res) {
  const parsed = createAuthoritySchema.parse(req.body);

  if (!canManageAuthorityLevel(req.user, parsed.authorityLevel)) {
    throw new ForbiddenError(`Your role cannot create ${parsed.authorityLevel} accounts`);
  }

  const mobileNumber = normalizeMobileNumber(parsed.mobileNumber);
  if (!isValidMobileNumber(mobileNumber)) {
    throw new BadRequestError('Valid mobile number is required');
  }

  const existingUser = await User.findOne({ mobileNumber }).lean();
  if (existingUser) throw new ConflictError('A user with this mobile number already exists');

  const existingCode = await AuthorityProfile.findOne({ employeeCode: parsed.employeeCode }).lean();
  if (existingCode) throw new ConflictError('Employee code already in use');

  // Determine & enforce parent jurisdiction scope
  let targetNpId = parsed.nagarPalikaId;
  let targetBlockId = parsed.blockId || null;
  let targetWardId = parsed.wardId || null;
  let parentAuthorityId = null;

  if (req.user.role === ROLES.AUTHORITY) {
    const creatorProf = req.user.authorityProfile;
    parentAuthorityId = creatorProf._id;
    targetNpId = String(creatorProf.nagarPalikaId);
    if (creatorProf.authorityLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY) {
      targetBlockId = String(creatorProf.blockId);
    }
  }

  if (!targetNpId) throw new BadRequestError('nagarPalikaId is required');
  const np = await NagarPalika.findById(targetNpId).lean();
  if (!np) throw new NotFoundError('Nagar Palika not found');

  if (
    parsed.authorityLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY ||
    parsed.authorityLevel === AUTHORITY_LEVELS.WARD_AUTHORITY
  ) {
    if (!targetBlockId) throw new BadRequestError('blockId is required for Block/Ward authority');
    const blk = await Block.findOne({ _id: targetBlockId, nagarPalikaId: targetNpId }).lean();
    if (!blk) throw new BadRequestError('Block does not belong to the specified Nagar Palika');
  } else {
    targetBlockId = null;
    targetWardId = null;
  }

  if (parsed.authorityLevel === AUTHORITY_LEVELS.DEPARTMENT_HEAD) {
    targetBlockId = null;
    targetWardId = null;
  } else if (parsed.authorityLevel === AUTHORITY_LEVELS.WARD_AUTHORITY) {
    if (!targetWardId) throw new BadRequestError('wardId is required for Ward authority');
    const ward = await Ward.findOne({
      _id: targetWardId,
      blockId: targetBlockId,
      nagarPalikaId: targetNpId
    }).lean();
    if (!ward) throw new BadRequestError('Ward does not belong to the specified Block and Nagar Palika');
  } else {
    targetWardId = null;
  }

  if (parsed.departmentId) {
    const dept = await Department.findById(parsed.departmentId).lean();
    if (!dept) throw new NotFoundError('Department not found');
  }

  const passwordHash = await bcrypt.hash(parsed.password, 12);
  const user = await User.create({
    mobileNumber,
    email: parsed.email ? parsed.email.toLowerCase() : undefined,
    passwordHash,
    role: ROLES.AUTHORITY,
    isVerified: true,
    status: 'ACTIVE'
  });

  const authorityProfile = await AuthorityProfile.create({
    userId: user._id,
    fullName: parsed.fullName,
    designation: parsed.designation,
    employeeCode: parsed.employeeCode,
    authorityLevel: parsed.authorityLevel,
    nagarPalikaId: targetNpId,
    blockId: targetBlockId,
    wardId: targetWardId,
    departmentId: parsed.departmentId || null,
    parentAuthorityId,
    createdBy: req.user._id,
    isActive: true
  });

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'AUTHORITY_CREATED',
    resourceType: 'AuthorityProfile',
    resourceId: authorityProfile._id,
    targetUserId: user._id,
    metadata: {
      authorityLevel: parsed.authorityLevel,
      nagarPalikaId: targetNpId,
      blockId: targetBlockId,
      wardId: targetWardId
    },
    req
  });

  const populated = await AuthorityProfile.findById(authorityProfile._id)
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code')
    .lean();

  res.status(201).json({
    success: true,
    data: populated
  });
}

export async function listSubordinateAuthorities(req, res) {
  const scopeFilter = buildAuthorityScopeFilter(req.user);
  const query = { ...scopeFilter };

  if (req.query.authorityLevel) query.authorityLevel = req.query.authorityLevel;
  if (req.query.isActive !== undefined) query.isActive = req.query.isActive === 'true';

  const items = await AuthorityProfile.find(query)
    .populate('userId', 'mobileNumber email status lastLoginAt')
    .populate('nagarPalikaId', 'name code')
    .populate('blockId', 'name code')
    .populate('wardId', 'name wardNumber code')
    .populate('departmentId', 'name code')
    .populate('parentAuthorityId', 'fullName designation authorityLevel')
    .sort({ authorityLevel: 1, createdAt: -1 })
    .lean();

  res.json({ success: true, data: items });
}

export async function updateAuthorityAccount(req, res) {
  const authority = await AuthorityProfile.findById(req.params.id);
  if (!authority) throw new NotFoundError('Authority profile not found');

  if (!canManageAuthorityLevel(req.user, authority.authorityLevel)) {
    throw new ForbiddenError('Cannot manage authority at or above your level');
  }

  if (req.user.role === ROLES.AUTHORITY) {
    const scope = buildAuthorityScopeFilter(req.user);
    if (scope.nagarPalikaId && String(authority.nagarPalikaId) !== String(scope.nagarPalikaId)) {
      throw new ForbiddenError('Target authority is outside your Nagar Palika');
    }
    if (scope.blockId && String(authority.blockId) !== String(scope.blockId)) {
      throw new ForbiddenError('Target authority is outside your Block');
    }
  }

  const schema = z.object({
    designation: z.string().trim().min(2).max(100).optional(),
    departmentId: z.string().nullable().optional(),
    isActive: z.boolean().optional(),
    isTemporarilyUnavailable: z.boolean().optional(),
    unavailableReason: z.string().trim().max(300).optional(),
    unavailableUntil: z.string().nullable().optional(),
    backupAuthorityId: z.string().nullable().optional()
  });
  const parsed = schema.parse(req.body);

  if (parsed.designation !== undefined) authority.designation = parsed.designation;
  if (parsed.departmentId !== undefined) authority.departmentId = parsed.departmentId;
  if (parsed.isTemporarilyUnavailable !== undefined) authority.isTemporarilyUnavailable = parsed.isTemporarilyUnavailable;
  if (parsed.unavailableReason !== undefined) authority.unavailableReason = parsed.unavailableReason;
  if (parsed.unavailableUntil !== undefined) {
    authority.unavailableUntil = parsed.unavailableUntil ? new Date(parsed.unavailableUntil) : null;
  }
  if (parsed.backupAuthorityId !== undefined) authority.backupAuthorityId = parsed.backupAuthorityId;
  if (parsed.isActive !== undefined) {
    authority.isActive = parsed.isActive;
    await User.findByIdAndUpdate(authority.userId, {
      status: parsed.isActive ? 'ACTIVE' : 'SUSPENDED'
    });
    await invalidateAuthCache(authority.userId);
  }
  await authority.save();

  await recordAuditLog({
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'AUTHORITY_UPDATED',
    resourceType: 'AuthorityProfile',
    resourceId: authority._id,
    targetUserId: authority.userId,
    metadata: parsed,
    req
  });

  res.json({ success: true, data: authority });
}
