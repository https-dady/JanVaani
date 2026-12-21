import mongoose from 'mongoose';
import { PUBLIC_REPORTER_NAME, ROLES } from '../config/constants.js';

const commentSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    authorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    authorRole: {
      type: String,
      enum: Object.values(ROLES),
      required: true
    },
    authorDisplayName: {
      type: String,
      default: PUBLIC_REPORTER_NAME
    },
    parentCommentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Comment',
      default: null,
      index: true
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000
    },
    isEdited: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false }
  },
  { timestamps: true }
);

commentSchema.index({ issueId: 1, createdAt: 1 });

export const Comment = mongoose.model('Comment', commentSchema, 'comments');
