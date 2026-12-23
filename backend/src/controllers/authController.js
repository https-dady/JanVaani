import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { PUBLIC_REPORTER_NAME, ROLES } from '../config/constants.js';
import { AuthorityProfile, CitizenProfile, PrivateIdentity, User } from '../models/index.js';
import { recordAuditLog } from '../services/auditService.js';
import { issueOtp, verifyOtp } from '../services/otpService.js';
import { isValidExpoPushToken } from '../services/notificationService.js';
import {
  createAuthSession,
  revokeAllUserSessions,
  revokeSessionByRefreshToken,
  rotateRefreshToken
} from '../services/tokenService.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../utils/errors.js';
import { isValidMobileNumber, normalizeMobileNumber } from '../utils/geo.js';

const signupRequestSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    mobileNumber: z.string().trim().min(8).max(20),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128)
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword']
  });

const signupVerifySchema = z.object({
  mobileNumber: z.string().trim().min(8).max(20),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits')
});

const loginSchema = z.object({
  mobileNumber: z.string().trim().min(4).max(100),
  password: z.string().min(1).max(128)
});

const forgotRequestSchema = z.object({
  mobileNumber: z.string().trim().min(8).max(20)
});

const forgotResetSchema = z
  .object({
    mobileNumber: z.string().trim().min(8).max(20),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
    newPassword: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128)
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword']
  });

async function buildUserPayload(user) {
  if (user.role === ROLES.CITIZEN) {
    const [profile, identity] = await Promise.all([
      CitizenProfile.findOne({ userId: user._id })
        .populate('defaultNagarPalikaId', 'name code')
        .populate('defaultBlockId', 'name code')
        .populate('defaultWardId', 'name wardNumber code')
        .lean(),
      // Only returned to the citizen themselves via /auth/me or login; never to others
      PrivateIdentity.findOne({ userId: user._id }).select('fullName mobileNumber verifiedChannel').lean()
    ]);

    return {
      id: String(user._id),
      role: user.role,
      status: user.status || 'ACTIVE',
      isVerified: user.isVerified,
      publicDisplayName: PUBLIC_REPORTER_NAME,
      fullName: identity?.fullName || PUBLIC_REPORTER_NAME,
      mobileNumber: identity?.mobileNumber || user.mobileNumber,
      anonymousByDefault: profile?.anonymousByDefault ?? true,
      notificationPreferences: profile?.notificationPreferences || {},
      pushTokenCount: Array.isArray(user.expoPushTokens) ? user.expoPushTokens.length : 0,
      activeStrikeCount: user.activeStrikeCount || 0,
      totalConfirmedViolations: user.totalConfirmedViolations || 0,
      restrictedUntil: user.restrictedUntil || null,
      suspensionReason: user.suspensionReason || '',
      suspendedAt: user.suspendedAt || null,
      stats: profile?.stats || { totalReports: 0, solvedReports: 0, hypesGiven: 0 },
      community: profile?.defaultWardId
        ? {
            nagarPalika: profile.defaultNagarPalikaId,
            block: profile.defaultBlockId,
            ward: profile.defaultWardId
          }
        : null
    };
  }

  if (user.role === ROLES.AUTHORITY) {
    const authority = await AuthorityProfile.findOne({ userId: user._id })
      .populate('nagarPalikaId', 'name code state district')
      .populate('blockId', 'name code')
      .populate('wardId', 'name wardNumber code')
      .populate('departmentId', 'name code')
      .lean();

    return {
      id: String(user._id),
      role: user.role,
      isVerified: user.isVerified,
      mobileNumber: user.mobileNumber,
      email: user.email || null,
      authorityProfile: authority
        ? {
            id: String(authority._id),
            fullName: authority.fullName,
            designation: authority.designation,
            employeeCode: authority.employeeCode,
            authorityLevel: authority.authorityLevel,
            nagarPalika: authority.nagarPalikaId,
            block: authority.blockId,
            ward: authority.wardId,
            department: authority.departmentId
          }
        : null
    };
  }

  const identity = await PrivateIdentity.findOne({ userId: user._id }).lean();
  return {
    id: String(user._id),
    role: user.role,
    isVerified: user.isVerified,
    fullName: identity?.fullName || 'Super Admin',
    mobileNumber: user.mobileNumber,
    email: user.email || null
  };
}

export async function requestCitizenSignupOtp(req, res) {
  const parsed = signupRequestSchema.parse(req.body);
  const mobileNumber = normalizeMobileNumber(parsed.mobileNumber);
  if (!isValidMobileNumber(mobileNumber)) {
    throw new BadRequestError('Please enter a valid mobile number (e.g. +919876543210 or 10-digit Indian mobile)');
  }

  const existing = await User.findOne({ mobileNumber }).lean();
  if (existing) {
    throw new ConflictError('An account with this mobile number already exists. Please log in.');
  }

  const passwordHash = await bcrypt.hash(parsed.password, 12);
  const otpMeta = await issueOtp({
    mobileNumber,
    purpose: 'SIGNUP',
    payload: {
      fullName: parsed.fullName,
      passwordHash
    }
  });

  res.status(200).json({
    success: true,
    message: `OTP dispatched via ${otpMeta.channel}`,
    data: {
      mobileNumber,
      ...otpMeta
    }
  });
}

export async function verifyCitizenSignupOtp(req, res) {
  const parsed = signupVerifySchema.parse(req.body);
  const mobileNumber = normalizeMobileNumber(parsed.mobileNumber);
  if (!isValidMobileNumber(mobileNumber)) {
    throw new BadRequestError('Invalid mobile number');
  }

  const existing = await User.findOne({ mobileNumber }).lean();
  if (existing) {
    throw new ConflictError('Account already verified. Please log in.');
  }

  const verified = await verifyOtp({ mobileNumber, purpose: 'SIGNUP', otp: parsed.otp });
  if (!verified?.payload?.passwordHash || !verified?.payload?.fullName) {
    throw new BadRequestError('Signup session expired. Please submit signup details again.');
  }

  const user = await User.create({
    mobileNumber,
    passwordHash: verified.payload.passwordHash,
    role: ROLES.CITIZEN,
    isVerified: true,
    status: 'ACTIVE',
    lastLoginAt: new Date()
  });

  try {
    await Promise.all([
      PrivateIdentity.create({
        userId: user._id,
        fullName: verified.payload.fullName,
        mobileNumber,
        verifiedChannel: verified.channel || 'SMS',
        verifiedAt: new Date()
      }),
      CitizenProfile.create({
        userId: user._id,
        publicDisplayName: PUBLIC_REPORTER_NAME,
        anonymousByDefault: true
      })
    ]);
  } catch (err) {
    await PrivateIdentity.deleteOne({ userId: user._id }).catch(() => {});
    await CitizenProfile.deleteOne({ userId: user._id }).catch(() => {});
    await User.deleteOne({ _id: user._id }).catch(() => {});
    throw err;
  }

  const tokens = await createAuthSession({
    user,
    deviceInfo: req.headers['user-agent'] || '',
    ipAddress: req.ip || ''
  });

  await recordAuditLog({
    actorUserId: user._id,
    actorRole: ROLES.CITIZEN,
    action: 'CITIZEN_REGISTERED',
    resourceType: 'User',
    resourceId: user._id,
    req
  });

  const userPayload = await buildUserPayload(user);
  res.status(201).json({
    success: true,
    message: 'Account verified and created successfully',
    data: {
      user: userPayload,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken
    }
  });
}

export async function login(req, res) {
  const parsed = loginSchema.parse(req.body);
  const rawInput = parsed.mobileNumber.trim();
  const normalizedMobile = normalizeMobileNumber(rawInput);

  const query = rawInput.includes('@')
    ? { email: rawInput.toLowerCase() }
    : { mobileNumber: normalizedMobile };

  const user = await User.findOne(query).select('+passwordHash');
  if (!user) {
    throw new UnauthorizedError('Invalid credentials');
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new ForbiddenError('Account temporarily locked due to repeated failed login attempts. Try again later.');
  }

  if (user.status === 'LOCKED' || (user.status !== 'ACTIVE' && user.role !== ROLES.CITIZEN)) {
    throw new ForbiddenError('Account is suspended or inactive');
  }

  const passwordValid = await bcrypt.compare(parsed.password, user.passwordHash);
  if (!passwordValid) {
    const attempts = (user.failedLoginAttempts || 0) + 1;
    const update = { failedLoginAttempts: attempts };
    if (attempts >= 6) {
      update.lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
    }
    await User.findByIdAndUpdate(user._id, update);
    throw new UnauthorizedError('Invalid credentials');
  }

  if (!user.isVerified) {
    throw new ForbiddenError('Mobile number verification is required before login');
  }

  if (user.role === ROLES.AUTHORITY) {
    const authProf = await AuthorityProfile.findOne({ userId: user._id, isActive: true }).lean();
    if (!authProf) {
      throw new ForbiddenError('Authority account has been deactivated');
    }
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await createAuthSession({
    user,
    deviceInfo: req.headers['user-agent'] || '',
    ipAddress: req.ip || ''
  });

  await recordAuditLog({
    actorUserId: user._id,
    actorRole: user.role,
    action: 'USER_LOGIN',
    resourceType: 'Session',
    resourceId: tokens.familyId,
    req
  });

  const userPayload = await buildUserPayload(user);
  res.json({
    success: true,
    data: {
      user: userPayload,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken
    }
  });
}

export async function requestForgotPasswordOtp(req, res) {
  const parsed = forgotRequestSchema.parse(req.body);
  const mobileNumber = normalizeMobileNumber(parsed.mobileNumber);
  if (!isValidMobileNumber(mobileNumber)) {
    throw new BadRequestError('Valid mobile number required');
  }

  const user = await User.findOne({ mobileNumber }).lean();
  if (!user) {
    throw new NotFoundError('No account registered with this mobile number');
  }

  const otpMeta = await issueOtp({ mobileNumber, purpose: 'RESET_PASSWORD' });
  res.json({
    success: true,
    message: `Password reset OTP dispatched via ${otpMeta.channel}`,
    data: {
      mobileNumber,
      ...otpMeta
    }
  });
}

export async function resetPasswordWithOtp(req, res) {
  const parsed = forgotResetSchema.parse(req.body);
  const mobileNumber = normalizeMobileNumber(parsed.mobileNumber);
  if (!isValidMobileNumber(mobileNumber)) {
    throw new BadRequestError('Valid mobile number required');
  }

  const user = await User.findOne({ mobileNumber });
  if (!user) {
    throw new NotFoundError('Account not found');
  }

  await verifyOtp({ mobileNumber, purpose: 'RESET_PASSWORD', otp: parsed.otp });

  user.passwordHash = await bcrypt.hash(parsed.newPassword, 12);
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();

  // Invalidate all existing sessions & refresh token families
  await revokeAllUserSessions(user._id);

  await recordAuditLog({
    actorUserId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_RESET_COMPLETED',
    resourceType: 'User',
    resourceId: user._id,
    req
  });

  res.json({
    success: true,
    message: 'Password updated successfully. All prior sessions have been signed out.'
  });
}

export async function refreshAccessToken(req, res) {
  const refreshToken = req.body?.refreshToken;
  if (!refreshToken) {
    throw new BadRequestError('refreshToken is required');
  }

  const rotated = await rotateRefreshToken({
    refreshToken,
    deviceInfo: req.headers['user-agent'] || '',
    ipAddress: req.ip || ''
  });

  res.json({
    success: true,
    data: {
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken
    }
  });
}

export async function logout(req, res) {
  const refreshToken = req.body?.refreshToken;
  const expoPushToken = typeof req.body?.expoPushToken === 'string' ? req.body.expoPushToken.trim() : '';
  const revokedUserId = await revokeSessionByRefreshToken(refreshToken);

  if (revokedUserId && isValidExpoPushToken(expoPushToken)) {
    await User.findByIdAndUpdate(revokedUserId, {
      $pull: { expoPushTokens: expoPushToken }
    }).catch(() => {});
  }

  res.json({ success: true, message: 'Logged out successfully' });
}

export async function getMe(req, res) {
  const user = await User.findById(req.user._id).lean();
  if (!user) throw new NotFoundError('User not found');
  const payload = await buildUserPayload(user);
  res.json({ success: true, data: payload });
}

export async function updateCitizenPreferences(req, res) {
  if (req.user.role !== ROLES.CITIZEN) {
    throw new ForbiddenError('Only citizens can update citizen preferences');
  }
  const schema = z.object({
    anonymousByDefault: z.boolean().optional(),
    notificationPreferences: z
      .object({
        inApp: z.boolean().optional(),
        push: z.boolean().optional(),
        whatsapp: z.boolean().optional(),
        sms: z.boolean().optional(),
        communityUpdates: z.boolean().optional()
      })
      .optional(),
    expoPushToken: z
      .string()
      .trim()
      .max(255)
      .refine((val) => isValidExpoPushToken(val), 'Invalid Expo push token format')
      .optional()
  });

  const parsed = schema.parse(req.body);
  const profile = await CitizenProfile.findOne({ userId: req.user._id });
  if (!profile) throw new NotFoundError('Citizen profile not found');

  if (parsed.anonymousByDefault !== undefined) {
    profile.anonymousByDefault = parsed.anonymousByDefault;
  }
  if (parsed.notificationPreferences) {
    profile.notificationPreferences = {
      ...profile.notificationPreferences.toObject?.() || profile.notificationPreferences,
      ...parsed.notificationPreferences
    };
  }
  await profile.save();

  let updatedUser = null;
  if (parsed.expoPushToken) {
    // Ensure a shared device token belongs exclusively to the currently active citizen
    await User.updateMany(
      { _id: { $ne: req.user._id }, expoPushTokens: parsed.expoPushToken },
      { $pull: { expoPushTokens: parsed.expoPushToken } }
    );
    updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { expoPushTokens: parsed.expoPushToken } },
      { new: true }
    )
      .select('expoPushTokens')
      .lean();
  }

  res.json({
    success: true,
    data: {
      anonymousByDefault: profile.anonymousByDefault,
      notificationPreferences: profile.notificationPreferences,
      ...(updatedUser
        ? {
            pushTokenRegistered: true,
            pushTokenCount: Array.isArray(updatedUser.expoPushTokens) ? updatedUser.expoPushTokens.length : 0
          }
        : {})
    }
  });
}
