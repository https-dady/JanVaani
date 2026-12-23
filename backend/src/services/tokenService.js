import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { invalidateAuthCache } from '../middleware/auth.js';
import { Session, User } from '../models/index.js';
import { UnauthorizedError } from '../utils/errors.js';

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseDurationMs(spec) {
  const match = /^(\d+)([smhd])$/.exec(String(spec || '30d').trim());
  if (!match) return 30 * 24 * 60 * 60 * 1000;
  const val = Number.parseInt(match[1], 10);
  const unit = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[match[2]];
  return val * unit;
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      tv: user.tokenVersion ?? 0
    },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpiresIn }
  );
}

export function signRefreshToken({ userId, familyId, tokenVersion }) {
  return jwt.sign(
    {
      sub: String(userId),
      fid: familyId,
      tv: tokenVersion ?? 0,
      jti: uuidv4()
    },
    env.jwtRefreshSecret,
    { expiresIn: env.jwtRefreshExpiresIn }
  );
}

export async function createAuthSession({ user, deviceInfo = '', ipAddress = '' }) {
  const familyId = uuidv4();
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken({
    userId: user._id,
    familyId,
    tokenVersion: user.tokenVersion ?? 0
  });

  await Session.create({
    userId: user._id,
    familyId,
    refreshTokenHash: hashToken(refreshToken),
    deviceInfo,
    ipAddress,
    expiresAt: new Date(Date.now() + parseDurationMs(env.jwtRefreshExpiresIn))
  });

  return { accessToken, refreshToken, familyId };
}

export async function rotateRefreshToken({ refreshToken, deviceInfo = '', ipAddress = '' }) {
  let decoded;
  try {
    decoded = jwt.verify(refreshToken, env.jwtRefreshSecret);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
  }

  const tokenHash = hashToken(refreshToken);
  const session = await Session.findOne({ refreshTokenHash: tokenHash });

  if (!session) {
    // Possible token reuse after rotation; revoke entire family if fid present
    if (decoded.fid) {
      await Session.updateMany({ familyId: decoded.fid, revokedAt: null }, { revokedAt: new Date() });
    }
    throw new UnauthorizedError('Refresh token session not recognized', 'TOKEN_REUSE_DETECTED');
  }

  if (session.revokedAt || session.expiresAt < new Date()) {
    await Session.updateMany({ familyId: session.familyId, revokedAt: null }, { revokedAt: new Date() });
    throw new UnauthorizedError('Refresh token has been revoked or expired', 'SESSION_REVOKED');
  }

  const user = await User.findById(session.userId);
  if (!user || user.status !== 'ACTIVE' || (user.tokenVersion ?? 0) !== (decoded.tv ?? 0)) {
    throw new UnauthorizedError('Account session invalidated', 'SESSION_INVALIDATED');
  }

  const nextAccessToken = signAccessToken(user);
  const nextRefreshToken = signRefreshToken({
    userId: user._id,
    familyId: session.familyId,
    tokenVersion: user.tokenVersion ?? 0
  });
  const nextHash = hashToken(nextRefreshToken);

  session.revokedAt = new Date();
  session.replacedByTokenHash = nextHash;
  await session.save();

  await Session.create({
    userId: user._id,
    familyId: session.familyId,
    refreshTokenHash: nextHash,
    deviceInfo: deviceInfo || session.deviceInfo,
    ipAddress: ipAddress || session.ipAddress,
    expiresAt: new Date(Date.now() + parseDurationMs(env.jwtRefreshExpiresIn))
  });

  return {
    user,
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken
  };
}

export async function revokeSessionByRefreshToken(refreshToken) {
  if (!refreshToken) return null;
  const tokenHash = hashToken(refreshToken);
  const session = await Session.findOne({ refreshTokenHash: tokenHash });
  if (session) {
    await Session.updateMany({ familyId: session.familyId, revokedAt: null }, { revokedAt: new Date() });
    return session.userId;
  }
  return null;
}

export async function revokeAllUserSessions(userId) {
  await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
  await Session.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
  await invalidateAuthCache(userId);
}
