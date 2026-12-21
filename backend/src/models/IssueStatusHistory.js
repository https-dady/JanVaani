import mongoose from 'mongoose';
import { ISSUE_STATUS, ROLES } from '../config/constants.js';

const issueStatusHistorySchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    previousStatus: {
      type: String,
      enum: [...Object.values(ISSUE_STATUS), null],
      default: null
    },
    newStatus: {
      type: String,
      enum: Object.values(ISSUE_STATUS),
      required: true
    },
    changedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    changedByRole: {
      type: String,
      enum: [...Object.values(ROLES), 'SYSTEM'],
      required: true
    },
    changedByLabel: {
      type: String,
      default: 'System'
    },
    publicNote: {
      type: String,
      required: true,
      trim: true
    },
    internalNote: {
      type: String,
      default: null,
      select: false
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true
    }
  },
  { timestamps: true }
);

issueStatusHistorySchema.index({ issueId: 1, timestamp: 1 });

export const IssueStatusHistory = mongoose.model(
  'IssueStatusHistory',
  issueStatusHistorySchema,
  'issue_status_history'
);
