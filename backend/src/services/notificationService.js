import axios from 'axios';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { CitizenProfile, Comment, Hype, Notification, User } from '../models/index.js';

const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const EXPO_SEND_CHUNK_SIZE = 100;
const EXPO_RECEIPT_CHUNK_SIZE = 1000;
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;
const DEFAULT_RECEIPT_DELAY_MS = 15000;

let ioInstance = null;

export function isValidExpoPushToken(token) {
  return typeof token === 'string' && EXPO_TOKEN_REGEX.test(token.trim());
}

function redactToken(token) {
  const s = String(token || '');
  if (s.length <= 12) return '***';
  return `${s.slice(0, 22)}...${s.slice(-4)}`;
}

function buildExpoHeaders() {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    ...(env.expoPushAccessToken ? { Authorization: `Bearer ${env.expoPushAccessToken}` } : {})
  };
}

function chunkArray(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
}

function sanitizePushData(data) {
  if (!data || typeof data !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) clean[k] = v;
  }
  return clean;
}

function isTokenUnregisteredError(errorCode, message = '') {
  if (errorCode === 'DeviceNotRegistered' || errorCode === 'InvalidPushToken') return true;
  const msg = String(message || '').toLowerCase();
  return msg.includes('not a registered push notification') || msg.includes('is not a valid expo push');
}

async function removeInvalidPushTokens(tokens) {
  const unique = [...new Set((tokens || []).filter((t) => typeof t === 'string' && t.trim()))];
  if (unique.length === 0) return [];
  await User.updateMany(
    { expoPushTokens: { $in: unique } },
    { $pull: { expoPushTokens: { $in: unique } } }
  );
  logger.info('Removed invalid or unregistered Expo push tokens', {
    count: unique.length,
    tokens: unique.map(redactToken)
  });
  return unique;
}

export function attachSocketIO(io) {
  ioInstance = io;
}

export function emitSocketEvent(rooms, event, payload) {
  if (!ioInstance) return false;
  const roomList = Array.isArray(rooms) ? rooms : [rooms];
  for (const room of roomList) {
    if (room) ioInstance.to(room).emit(event, payload);
  }
  return true;
}

/**
 * Dispatch notifications through the Expo Push API (FCM v1 on Android) and inspect ticket results.
 */
export async function sendExpoPush(tokens, title, body, data = {}) {
  const rawTokens = [...new Set((tokens || []).filter((t) => typeof t === 'string').map((t) => t.trim()))];
  if (rawTokens.length === 0) {
    return {
      ok: false,
      status: 'SKIPPED',
      attemptedCount: 0,
      acceptedCount: 0,
      failedCount: 0,
      ticketIds: [],
      ticketRecords: [],
      invalidTokensRemoved: [],
      errors: []
    };
  }

  const validTokens = [];
  const malformedTokens = [];
  for (const token of rawTokens) {
    if (isValidExpoPushToken(token)) validTokens.push(token);
    else malformedTokens.push(token);
  }

  const tokensToRemove = [...malformedTokens];
  const ticketRecords = [];
  const errors = [];
  let failedCount = malformedTokens.length;

  for (const malformed of malformedTokens) {
    errors.push({
      token: redactToken(malformed),
      code: 'InvalidPushToken',
      message: 'Malformed Expo push token format removed from user record'
    });
  }

  if (validTokens.length > 0) {
    const cleanData = sanitizePushData(data);
    const chunks = chunkArray(validTokens, EXPO_SEND_CHUNK_SIZE);

    for (const chunk of chunks) {
      const messages = chunk.map((to) => ({
        to,
        sound: 'default',
        channelId: 'default',
        priority: 'high',
        title,
        body,
        data: cleanData
      }));

      try {
        const response = await axios.post(EXPO_PUSH_SEND_URL, messages, {
          headers: buildExpoHeaders(),
          timeout: 8000
        });

        const topErrors = Array.isArray(response.data?.errors) ? response.data.errors : [];
        if (topErrors.length > 0) {
          failedCount += chunk.length;
          for (const errItem of topErrors) {
            errors.push({
              code: errItem.code || 'EXPO_API_ERROR',
              message: errItem.message || 'Expo Push API request error'
            });
          }
          logger.warn('Expo push API returned request-level errors', { errors: topErrors });
          continue;
        }

        const tickets = Array.isArray(response.data?.data) ? response.data.data : [];
        if (tickets.length === 0) {
          failedCount += chunk.length;
          errors.push({
            code: 'EMPTY_TICKET_RESPONSE',
            message: 'Expo Push API did not return push tickets'
          });
          continue;
        }

        tickets.forEach((ticket, idx) => {
          const targetToken = chunk[idx];
          if (ticket?.status === 'ok' && ticket.id) {
            ticketRecords.push({ id: ticket.id, token: targetToken });
          } else {
            failedCount += 1;
            const errCode = ticket?.details?.error || 'TICKET_ERROR';
            const errMsg = ticket?.message || 'Expo push ticket failed';
            errors.push({
              token: redactToken(targetToken),
              code: errCode,
              message: errMsg
            });
            if (isTokenUnregisteredError(errCode, errMsg) && targetToken) {
              tokensToRemove.push(targetToken);
            }
          }
        });
      } catch (err) {
        failedCount += chunk.length;
        const httpStatus = err.response?.status;
        const apiErrors = err.response?.data?.errors;
        const code =
          httpStatus === 401 || httpStatus === 403
            ? 'EXPO_AUTH_ERROR'
            : httpStatus
              ? `HTTP_${httpStatus}`
              : err.code || 'NETWORK_ERROR';
        const message =
          (Array.isArray(apiErrors) && apiErrors[0]?.message) || err.message || 'Expo push dispatch error';
        errors.push({ code, httpStatus: httpStatus || null, message });
        logger.warn('Expo push notification dispatch failed', {
          code,
          httpStatus: httpStatus || null,
          error: message
        });
      }
    }
  }

  const invalidTokensRemoved = await removeInvalidPushTokens(tokensToRemove);
  const acceptedCount = ticketRecords.length;
  let status = 'FAILED';
  if (acceptedCount > 0 && failedCount === 0) status = 'TICKET_OK';
  else if (acceptedCount > 0 && failedCount > 0) status = 'PARTIAL';

  return {
    ok: acceptedCount > 0,
    status,
    attemptedCount: rawTokens.length,
    acceptedCount,
    failedCount,
    ticketIds: ticketRecords.map((t) => t.id),
    ticketRecords,
    invalidTokensRemoved,
    errors
  };
}

/**
 * Query Expo Push Receipts for previously accepted ticket IDs and purge invalid device tokens.
 */
export async function checkExpoPushReceipts({ notificationId = null, ticketRecords = [] }) {
  const validRecords = (ticketRecords || []).filter((r) => r?.id);
  if (validRecords.length === 0) {
    return { checkedCount: 0, deliveredCount: 0, failedCount: 0, invalidTokensRemoved: [], errors: [] };
  }

  const tokenByTicketId = new Map(validRecords.map((r) => [r.id, r.token]));
  const chunks = chunkArray(
    validRecords.map((r) => r.id),
    EXPO_RECEIPT_CHUNK_SIZE
  );

  let checkedCount = 0;
  let deliveredCount = 0;
  let failedCount = 0;
  const tokensToRemove = [];
  const receiptErrors = [];

  for (const ids of chunks) {
    try {
      const response = await axios.post(
        EXPO_PUSH_RECEIPTS_URL,
        { ids },
        {
          headers: buildExpoHeaders(),
          timeout: 8000
        }
      );

      const receiptsMap = response.data?.data || {};
      for (const ticketId of ids) {
        const receipt = receiptsMap[ticketId];
        if (!receipt) continue;
        checkedCount += 1;

        const token = tokenByTicketId.get(ticketId);
        if (receipt.status === 'ok') {
          deliveredCount += 1;
        } else {
          failedCount += 1;
          const errCode = receipt.details?.error || 'RECEIPT_ERROR';
          const errMsg = receipt.message || 'Expo delivery receipt reported failure';
          receiptErrors.push({
            ticketId,
            token: redactToken(token),
            code: errCode,
            message: errMsg
          });
          if (isTokenUnregisteredError(errCode, errMsg) && token) {
            tokensToRemove.push(token);
          }
        }
      }
    } catch (err) {
      const httpStatus = err.response?.status || null;
      receiptErrors.push({
        code: httpStatus === 401 || httpStatus === 403 ? 'EXPO_AUTH_ERROR' : 'RECEIPT_FETCH_ERROR',
        httpStatus,
        message: err.message
      });
      logger.warn('Expo push receipt check failed', { httpStatus, error: err.message });
    }
  }

  const invalidTokensRemoved = await removeInvalidPushTokens(tokensToRemove);

  if (notificationId && checkedCount > 0) {
    let nextStatus = 'FAILED';
    if (deliveredCount > 0 && failedCount === 0) nextStatus = 'DELIVERED';
    else if (deliveredCount > 0 && failedCount > 0) nextStatus = 'PARTIAL';

    await Notification.findByIdAndUpdate(notificationId, {
      $set: {
        'channelsDispatched.push': deliveredCount > 0,
        'pushDelivery.status': nextStatus,
        'pushDelivery.acceptedCount': deliveredCount,
        'pushDelivery.failedCount': failedCount,
        'pushDelivery.receiptCheckedAt': new Date(),
        ...(receiptErrors.length > 0 ? { 'pushDelivery.errors': receiptErrors } : {})
      }
    }).catch(() => {});
  }

  return {
    checkedCount,
    deliveredCount,
    failedCount,
    invalidTokensRemoved,
    errors: receiptErrors
  };
}

function schedulePushReceiptCheck(notificationId, ticketRecords, delayMs = DEFAULT_RECEIPT_DELAY_MS) {
  if (env.nodeEnv === 'test' || !ticketRecords?.length) return;
  const timer = setTimeout(() => {
    checkExpoPushReceipts({ notificationId, ticketRecords }).catch((err) => {
      logger.warn('Scheduled Expo receipt reconciliation failed', { error: err.message });
    });
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();
}

export async function createNotification({
  recipientUserId,
  type,
  title,
  body,
  issueId = null,
  metadata = {},
  sendPush = true
}) {
  if (!recipientUserId) return null;

  const [user, citizenProfile] = await Promise.all([
    User.findById(recipientUserId).select('role expoPushTokens').lean(),
    CitizenProfile.findOne({ userId: recipientUserId }).select('notificationPreferences').lean()
  ]);

  if (!user) return null;

  const prefs = citizenProfile?.notificationPreferences || {
    inApp: true,
    push: true,
    communityUpdates: true
  };

  if (citizenProfile && prefs.inApp === false) {
    return null;
  }

  const socketDelivered = Boolean(ioInstance);

  let pushResult = {
    ok: false,
    status: 'NOT_APPLICABLE',
    attemptedCount: 0,
    acceptedCount: 0,
    failedCount: 0,
    ticketIds: [],
    ticketRecords: [],
    errors: []
  };

  if (sendPush && prefs.push !== false && user.expoPushTokens?.length) {
    pushResult = await sendExpoPush(user.expoPushTokens, title, body, {
      type,
      issueId: issueId ? String(issueId) : null
    });
  } else if (sendPush && prefs.push === false) {
    pushResult.status = 'SKIPPED';
  }

  const notification = await Notification.create({
    recipientUserId,
    type,
    title,
    body,
    issueId,
    channelsDispatched: {
      inApp: true,
      socket: socketDelivered,
      push: pushResult.ok,
      whatsapp: false,
      sms: false
    },
    pushDelivery: {
      status: pushResult.status,
      attemptedCount: pushResult.attemptedCount,
      acceptedCount: pushResult.acceptedCount,
      failedCount: pushResult.failedCount,
      ticketIds: pushResult.ticketIds,
      errors: pushResult.errors,
      receiptCheckedAt: null
    },
    metadata
  });

  if (pushResult.ticketRecords.length > 0) {
    schedulePushReceiptCheck(notification._id, pushResult.ticketRecords);
  }

  if (ioInstance) {
    emitSocketEvent(`user:${String(recipientUserId)}`, 'notification:new', {
      id: String(notification._id),
      type,
      title,
      body,
      issueId: issueId ? String(issueId) : null,
      isRead: false,
      createdAt: notification.createdAt,
      metadata
    });
  }

  return notification;
}

export async function notifyIssueParticipants({
  issue,
  type,
  title,
  body,
  excludeUserId = null,
  includeReporter = true,
  includeEngagedCitizens = true,
  metadata = {}
}) {
  const recipientIds = new Set();

  if (includeReporter && issue.reporterUserId) {
    recipientIds.add(String(issue.reporterUserId));
  }

  if (includeEngagedCitizens) {
    const [hypes, comments] = await Promise.all([
      Hype.find({ issueId: issue._id }).select('userId').limit(200).lean(),
      Comment.find({ issueId: issue._id, isDeleted: false }).select('authorUserId').limit(200).lean()
    ]);
    for (const h of hypes) recipientIds.add(String(h.userId));
    for (const c of comments) recipientIds.add(String(c.authorUserId));
  }

  if (excludeUserId) {
    recipientIds.delete(String(excludeUserId));
  }

  const results = [];
  for (const uid of recipientIds) {
    // Avoid flooding same notification type on same issue within 5 mins
    const recent = await Notification.findOne({
      recipientUserId: uid,
      issueId: issue._id,
      type,
      createdAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) }
    })
      .select('_id')
      .lean();
    if (!recent) {
      results.push(
        createNotification({
          recipientUserId: uid,
          type,
          title,
          body,
          issueId: issue._id,
          metadata
        })
      );
    }
  }

  return Promise.all(results);
}
