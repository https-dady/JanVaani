import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from '../config/constants.js';

const notificationSchema = new mongoose.Schema(
  {
    recipientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      required: true,
      index: true
    },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      default: null,
      index: true
    },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
    channelsDispatched: {
      inApp: { type: Boolean, default: true },
      socket: { type: Boolean, default: false },
      push: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: false },
      sms: { type: Boolean, default: false }
    },
    pushDelivery: {
      status: {
        type: String,
        enum: ['NOT_APPLICABLE', 'SKIPPED', 'TICKET_OK', 'PARTIAL', 'DELIVERED', 'FAILED'],
        default: 'NOT_APPLICABLE'
      },
      attemptedCount: { type: Number, default: 0 },
      acceptedCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      ticketIds: { type: [String], default: [] },
      errors: { type: [mongoose.Schema.Types.Mixed], default: [] },
      receiptCheckedAt: { type: Date, default: null }
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: true }
);

notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema, 'notifications');
