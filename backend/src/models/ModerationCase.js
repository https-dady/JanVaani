import mongoose from 'mongoose';

const moderationCaseSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    reporterUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    triggerSource: {
      type: String,
      enum: ['AI_RELEVANCE', 'DUPLICATE_ABUSE', 'LOCATION_MISMATCH', 'INTEGRITY_SIGNAL', 'MULTI_FACTOR', 'MANUAL_REPORT'],
      required: true
    },
    severity: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH'],
      default: 'MEDIUM',
      index: true
    },
    status: {
      type: String,
      enum: ['PENDING_REVIEW', 'UNDER_REVIEW', 'DISMISSED', 'CONFIRMED_VIOLATION'],
      default: 'PENDING_REVIEW',
      index: true
    },
    isHeldFromPublic: {
      type: Boolean,
      default: false
    },
    reasons: {
      type: [String],
      default: []
    },
    aiConfidence: {
      type: Number,
      default: null
    },
    relevanceScore: {
      type: Number,
      default: null
    },
    categoryAlignmentScore: {
      type: Number,
      default: null
    },
    predictedCategory: {
      type: String,
      default: null
    },
    selectedCategory: {
      type: String,
      default: null
    },
    evidenceSource: {
      type: String,
      enum: ['LIVE_CAMERA', 'GALLERY', 'LIVE_WEBCAM'],
      default: 'LIVE_CAMERA'
    },
    imageUrls: {
      type: [String],
      default: []
    },
    duplicateMatches: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    locationInconsistencies: {
      type: [String],
      default: []
    },
    metadataSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reviewedAt: {
      type: Date,
      default: null
    },
    decisionNotes: {
      type: String,
      default: ''
    },
    strikeNumberIssued: {
      type: Number,
      default: null
    }
  },
  { timestamps: true }
);

moderationCaseSchema.index({ status: 1, severity: -1, createdAt: -1 });
moderationCaseSchema.index({ reporterUserId: 1, status: 1 });

export const ModerationCase = mongoose.model('ModerationCase', moderationCaseSchema, 'moderation_cases');
