import axios from 'axios';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { CitizenProfile, Comment, Hype, Notification, User } from '../models/index.js';

let ioInstance = null;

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

async function sendExpoPush(tokens, title, body, data) {
  if (!tokens || tokens.length === 0) return false;
  const validTokens = tokens.filter((t) => typeof t === 'string' && t.startsWith('ExponentPushToken'));
  if (validTokens.length === 0) return false;

  try {
    await axios.post(
      'https://exp.host/--/api/v2/push/send',
      validTokens.map((to) => ({ to, sound: 'default', title, body, data })),
      {
        headers: {
          'Content-Type': 'application/json',
          ...(env.expoPushAccessToken ? { Authorization: `Bearer ${env.expoPushAccessToken}` } : {})
        },
        timeout: 6000
      }
    );
    return true;
  } catch (err) {
    logger.warn('Expo push notification dispatch failed', { error: err.message });
    return false;
  }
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

  let socketDelivered = false;
  if (ioInstance) {
    socketDelivered = true;
  }

  let pushDelivered = false;
  if (sendPush && prefs.push !== false && user.expoPushTokens?.length) {
    pushDelivered = await sendExpoPush(user.expoPushTokens, title, body, {
      type,
      issueId: issueId ? String(issueId) : null
    });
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
      push: pushDelivered,
      whatsapp: false,
      sms: false
    },
    metadata
  });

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
