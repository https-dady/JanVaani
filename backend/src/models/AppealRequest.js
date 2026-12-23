import mongoose from 'mongoose';

const appealRequestSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    moderationCaseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ModerationCase',
      default: null
    },
    strikeRecordId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StrikeRecord',
      default: null
    },
    type: {
      type: String,
      enum: ['STRIKE_APPEAL', 'SUSPENSION_APPEAL', 'FLAG_APPEAL'],
      required: true
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 1500
    },
    evidenceNote: {
      type: String,
      default: '',
      maxlength: 1000
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    decisionNote: {
      type: String,
      default: ''
    },
    reviewedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

appealRequestSchema.index({ status: 1, createdAt: -1 });

export const AppealRequest = mongoose.model('AppealRequest', appealRequestSchema, 'appeal_requests');
