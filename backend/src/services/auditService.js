import { AuditLog } from '../models/index.js';
import { logger } from '../config/logger.js';

export async function recordAuditLog({
  actorUserId = null,
  actorRole = 'SYSTEM',
  action,
  resourceType,
  resourceId = null,
  targetUserId = null,
  reason = '',
  req = null,
  metadata = {}
}) {
  try {
    const ipAddress =
      req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
      req?.ip ||
      req?.socket?.remoteAddress ||
      '';
    const userAgent = req?.headers?.['user-agent'] || '';

    return await AuditLog.create({
      actorUserId,
      actorRole,
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      targetUserId,
      reason,
      ipAddress,
      userAgent,
      metadata
    });
  } catch (err) {
    logger.error('Failed to write audit log', { action, error: err.message });
    return null;
  }
}
