import { Notification } from '../models/index.js';
import { NotFoundError } from '../utils/errors.js';

export async function listNotifications(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page || '1', 10));
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit || '30', 10)));

  const [items, unreadCount, total] = await Promise.all([
    Notification.find({ recipientUserId: req.user._id })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments({ recipientUserId: req.user._id, isRead: false }),
    Notification.countDocuments({ recipientUserId: req.user._id })
  ]);

  res.json({
    success: true,
    data: {
      unreadCount,
      items: items.map((n) => ({ ...n, id: String(n._id) })),
      pagination: { page, limit, total }
    }
  });
}

export async function markNotificationRead(req, res) {
  const updated = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipientUserId: req.user._id },
    { isRead: true, readAt: new Date() },
    { new: true }
  );
  if (!updated) throw new NotFoundError('Notification not found');
  res.json({ success: true, data: updated });
}

export async function markAllNotificationsRead(req, res) {
  await Notification.updateMany(
    { recipientUserId: req.user._id, isRead: false },
    { isRead: true, readAt: new Date() }
  );
  res.json({ success: true, message: 'All notifications marked as read' });
}
